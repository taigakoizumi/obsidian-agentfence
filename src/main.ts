import {
  MarkdownView,
  Menu,
  Notice,
  Plugin,
  TAbstractFile,
  TFile,
  TFolder,
  WorkspaceLeaf,
  getAllTags,
} from "obsidian";
import {
  DEFAULT_SETTINGS,
  VIEW_TYPE_DASHBOARD,
  ZONE_METADATA,
  ZONE_ORDER,
} from "./constants";
import { renderMcpPolicyJson } from "./core/policyRenderer";
import { PolicySyncService } from "./core/policySyncService";
import { SanctuaryGuardEngine } from "./core/sanctuaryGuard";
import { scanReadableNotesForSecrets } from "./core/secretScanner";
import {
  getDirectFolderRule,
  normalizeVaultPath,
  removeFolderRule,
  resolveZone,
  upsertFolderRule,
} from "./core/zoneResolver";
import type {
  AgentFenceSettings,
  NoteZoneMetadata,
  SecretFinding,
  VaultZoneStats,
  ViolationEvent,
  ZoneResolution,
  ZoneType,
} from "./types";
import { AgentFenceDashboardView } from "./ui/dashboardView";
import { ExplorerDecorator } from "./ui/explorerDecorator";
import { AgentFenceSettingTab } from "./ui/settingsTab";
import { SyncPreviewModal } from "./ui/syncPreviewModal";
import { ViolationModal } from "./ui/violationModal";

export default class AgentFencePlugin extends Plugin {
  public settings: AgentFenceSettings = { ...DEFAULT_SETTINGS };
  public syncService!: PolicySyncService;
  public guardEngine!: SanctuaryGuardEngine;
  public explorerDecorator!: ExplorerDecorator;

  private statusBarEl: HTMLElement | null = null;
  private outOfSyncCount = 0;
  public exposedSecrets: SecretFinding[] = [];
  public lastSecretScanAt: string | null = null;

  public async onload(): Promise<void> {
    await this.loadSettings();

    this.guardEngine = new SanctuaryGuardEngine(() => this.settings.guard);
    this.syncService = new PolicySyncService(this.app, (path) => {
      this.guardEngine.markInternalEdit(path);
    });
    this.explorerDecorator = new ExplorerDecorator(
      this.app,
      () => this.settings
    );

    this.registerView(
      VIEW_TYPE_DASHBOARD,
      (leaf) => new AgentFenceDashboardView(leaf, this)
    );

    this.addRibbonIcon("shield", "Open AgentFence dashboard", () => {
      void this.activateDashboardView();
    });

    this.statusBarEl = this.addStatusBarItem();
    this.statusBarEl.addClass("agentfence-status-bar");
    this.statusBarEl.addEventListener("click", () => {
      void this.activateDashboardView();
    });

    this.registerCommands();
    this.registerContextMenus();
    this.registerVaultWatchers();

    this.addSettingTab(new AgentFenceSettingTab(this.app, this));

    this.app.workspace.onLayoutReady(() => {
      this.explorerDecorator.start();
      this.updateStatusBar();
      void this.primeGuardedSnapshots();
      void this.refreshOutOfSyncIndicator();
      void this.scanReadableZonesForSecrets(false);
    });
  }

  public onunload(): void {
    this.explorerDecorator?.destroy();
    this.guardEngine?.clearSnapshots();
  }

  public async loadSettings(): Promise<void> {
    const loaded = (await this.loadData()) as Partial<AgentFenceSettings> | null;
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...(loaded ?? {}),
      syncTargets: {
        ...DEFAULT_SETTINGS.syncTargets,
        ...(loaded?.syncTargets ?? {}),
      },
      guard: {
        ...DEFAULT_SETTINGS.guard,
        ...(loaded?.guard ?? {}),
      },
      folderRules: loaded?.folderRules ?? [...DEFAULT_SETTINGS.folderRules],
      sanctuaryTags: loaded?.sanctuaryTags ?? [...DEFAULT_SETTINGS.sanctuaryTags],
      referenceTags: loaded?.referenceTags ?? [...DEFAULT_SETTINGS.referenceTags],
      sandboxTags: loaded?.sandboxTags ?? [...DEFAULT_SETTINGS.sandboxTags],
      protectedSystemPaths: this.ensureConfigDirProtected(
        loaded?.protectedSystemPaths ?? [...DEFAULT_SETTINGS.protectedSystemPaths]
      ),
      managedClaudeDenyRules: loaded?.managedClaudeDenyRules ?? [],
    };
  }

  public async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.explorerDecorator?.refresh();
    await this.refreshOutOfSyncIndicator();
    this.updateStatusBar();
    void this.refreshDashboardViews();
  }

  public async refreshOutOfSyncIndicator(): Promise<void> {
    try {
      const { statuses } = await this.syncService.getSyncStatuses(this.settings);
      this.outOfSyncCount = statuses.filter((s) => s.enabled && !s.inSync).length;
    } catch {
      this.outOfSyncCount = 0;
    }
    this.updateStatusBar();
  }

  public async copyMcpPolicyJson(): Promise<void> {
    const json = renderMcpPolicyJson(this.settings);
    await navigator.clipboard.writeText(json);
    new Notice("Copied AgentFence MCP policy JSON to clipboard.");
  }

  public async saveSettingsAndMaybeSync(): Promise<void> {
    await this.saveSettings();
    if (this.settings.autoSyncOnRuleChange) {
      await this.syncPolicyFiles(false);
    }
  }

  public getNoteMetadata(file: TFile): NoteZoneMetadata {
    const cache = this.app.metadataCache.getFileCache(file);
    if (!cache) return {};
    const tags = getAllTags(cache) ?? [];
    const frontmatter = cache.frontmatter
      ? (cache.frontmatter as Record<string, unknown>)
      : null;
    return { tags, frontmatter };
  }

  public resolveFileZone(file: TAbstractFile): ZoneResolution {
    if (file instanceof TFile) {
      return resolveZone(file.path, this.settings, this.getNoteMetadata(file));
    }
    return resolveZone(file.path, this.settings);
  }

  public computeVaultZoneStats(baseCount: number): VaultZoneStats {
    const files = this.app.vault.getMarkdownFiles();
    let sanctuaryFiles = 0;
    let referenceFiles = 0;
    let sandboxFiles = 0;

    for (const file of files) {
      const resolution = this.resolveFileZone(file);
      if (resolution.zone === "sanctuary") sanctuaryFiles++;
      else if (resolution.zone === "reference") referenceFiles++;
      else sandboxFiles++;
    }

    return {
      sanctuaryFiles,
      referenceFiles,
      sandboxFiles,
      totalFiles: files.length,
      folderRuleCount: this.settings.folderRules.length,
      baseCount,
      openViolations: this.guardEngine.getOpenViolations().length,
      exposedSecrets: this.exposedSecrets.length,
    };
  }

  public async scanReadableZonesForSecrets(
    showNotice = false
  ): Promise<SecretFinding[]> {
    const files = this.app.vault.getMarkdownFiles();
    const maxBytes = this.settings.guard.maxSnapshotSizeKb * 1024;
    const readableNotes: Array<{ path: string; zone: ZoneType; content: string }> = [];

    for (const file of files) {
      const resolution = this.resolveFileZone(file);
      if (resolution.zone === "sanctuary") {
        continue;
      }
      if (file.stat.size > maxBytes) {
        continue;
      }
      try {
        const content = await this.app.vault.cachedRead(file);
        readableNotes.push({
          path: file.path,
          zone: resolution.zone,
          content,
        });
      } catch {
        // Ignore unreadable files
      }
    }

    this.exposedSecrets = scanReadableNotesForSecrets(readableNotes);
    this.lastSecretScanAt = new Date().toISOString();
    this.updateStatusBar();

    if (showNotice) {
      if (this.exposedSecrets.length > 0) {
        new Notice(
          `AgentFence found ${this.exposedSecrets.length} potential secret(s) in AI-readable zones. Open the dashboard to lock them.`,
          8000
        );
      } else {
        new Notice("AgentFence secret scan clean: no API keys or tokens detected in Reference/Sandbox notes.");
      }
    }

    return this.exposedSecrets;
  }

  public async lockNoteAsSanctuary(notePath: string): Promise<boolean> {
    const file = this.app.vault.getAbstractFileByPath(normalizeVaultPath(notePath));
    if (!(file instanceof TFile)) {
      new Notice(`File not found: ${notePath}`);
      return false;
    }
    await this.setNoteFrontmatterZone(file, "sanctuary");
    await this.primeGuardedSnapshots();
    await this.scanReadableZonesForSecrets(false);
    await this.refreshDashboardViews();
    return true;
  }

  public async primeGuardedSnapshots(): Promise<void> {
    if (!this.settings.guard.enabled) return;

    const files = this.app.vault.getMarkdownFiles();
    for (const file of files) {
      const resolution = this.resolveFileZone(file);
      if (!this.guardEngine.isZoneGuarded(resolution)) {
        continue;
      }
      if (file.stat.size > this.settings.guard.maxSnapshotSizeKb * 1024) {
        continue;
      }
      try {
        const content = await this.app.vault.cachedRead(file);
        this.guardEngine.recordSnapshot(file.path, content);
      } catch {
        // Ignore files that cannot be read at startup
      }
    }
  }

  public async syncPolicyFiles(showNotice: boolean): Promise<void> {
    const result = await this.syncService.executeSync(this.settings);
    this.settings.managedClaudeDenyRules = result.nextManagedClaudeDenyRules;
    this.settings.lastSyncedAt = new Date().toISOString();
    await this.saveSettings();

    if (showNotice) {
      if (result.writtenPaths.length > 0) {
        new Notice(
          `AgentFence synced ${result.writtenPaths.length} file(s): ${result.writtenPaths.join(", ")}`
        );
      } else {
        new Notice("AgentFence policy files are already up to date.");
      }
    }
  }

  public async openSyncPreviewModal(): Promise<void> {
    const { renderedFiles } = await this.syncService.previewSync(this.settings);
    const modal = new SyncPreviewModal(this.app, renderedFiles, async () => {
      await this.syncPolicyFiles(true);
      await this.refreshDashboardViews();
    });
    modal.open();
  }

  public openViolationModal(event: ViolationEvent): void {
    const modal = new ViolationModal(this.app, event, {
      onRestore: async (target) => {
        await this.restoreViolation(target);
      },
      onAccept: async (target) => {
        this.guardEngine.markViolationStatus(target.id, "accepted");
        this.updateStatusBar();
        await this.refreshDashboardViews();
      },
      onOpenNote: async (notePath) => {
        const file = this.app.vault.getAbstractFileByPath(notePath);
        if (file instanceof TFile) {
          await this.app.workspace.getLeaf(false).openFile(file);
        } else {
          new Notice(`File does not currently exist: ${notePath}`);
        }
      },
    });
    modal.open();
  }

  public async restoreViolation(event: ViolationEvent): Promise<void> {
    const cleanPath = normalizeVaultPath(event.path);
    this.guardEngine.markInternalEdit(cleanPath);

    if (event.kind === "created") {
      const existing = this.app.vault.getAbstractFileByPath(cleanPath);
      if (existing instanceof TFile) {
        await this.app.fileManager.trashFile(existing);
      }
      this.guardEngine.markViolationStatus(event.id, "reverted");
    } else if (event.beforeContent !== null) {
      const existing = this.app.vault.getAbstractFileByPath(cleanPath);
      if (existing instanceof TFile) {
        await this.app.vault.modify(existing, event.beforeContent);
      } else {
        await this.app.vault.create(cleanPath, event.beforeContent);
      }
      this.guardEngine.markViolationStatus(event.id, "reverted");
    }

    this.updateStatusBar();
    await this.refreshDashboardViews();
  }

  public async activateDashboardView(): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | null =
      workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD)[0] ?? null;

    if (!leaf) {
      leaf = workspace.getRightLeaf(false);
      if (leaf) {
        await leaf.setViewState({
          type: VIEW_TYPE_DASHBOARD,
          active: true,
        });
      }
    }

    if (leaf) {
      void workspace.revealLeaf(leaf);
    }
  }

  public async refreshDashboardViews(): Promise<void> {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_DASHBOARD);
    for (const leaf of leaves) {
      const view = leaf.view;
      if (view instanceof AgentFenceDashboardView) {
        await view.refresh();
      }
    }
  }

  public updateStatusBar(): void {
    if (!this.statusBarEl) return;

    if (!this.settings.showStatusBar) {
      this.statusBarEl.hide();
      return;
    }

    this.statusBarEl.show();
    this.statusBarEl.empty();

    const activeFile = this.app.workspace.getActiveFile();
    const openViolations = this.guardEngine.getOpenViolations().length;

    if (activeFile) {
      const resolved = this.resolveFileZone(activeFile);
      const meta = ZONE_METADATA[resolved.zone];
      this.statusBarEl.createSpan({
        text: `Fence: ${meta.shortLabel}`,
        cls: `agentfence-status-pill agentfence-zone-${resolved.zone}`,
      });
      this.statusBarEl.setAttribute(
        "title",
        `AgentFence: ${meta.label} (matched via ${resolved.source}: ${resolved.matchedPattern})`
      );
    } else {
      this.statusBarEl.createSpan({
        text: "Fence",
        cls: "agentfence-status-pill",
      });
    }

    if (openViolations > 0) {
      this.statusBarEl.createSpan({
        text: ` · ${openViolations} alert${openViolations > 1 ? "s" : ""}`,
        cls: "agentfence-status-alert",
      });
    } else if (this.exposedSecrets.length > 0) {
      this.statusBarEl.createSpan({
        text: ` · ${this.exposedSecrets.length} secret${this.exposedSecrets.length > 1 ? "s" : ""}`,
        cls: "agentfence-status-alert",
      });
    } else if (this.outOfSyncCount > 0) {
      this.statusBarEl.createSpan({
        text: ` · ${this.outOfSyncCount} out of sync`,
        cls: "agentfence-status-drift",
      });
    }
  }

  private registerCommands(): void {
    this.addCommand({
      id: "open-dashboard",
      name: "Open dashboard",
      callback: () => {
        void this.activateDashboardView();
      },
    });

    this.addCommand({
      id: "sync-policy-files",
      name: "Sync AI policy files now",
      callback: () => {
        void this.syncPolicyFiles(true);
      },
    });

    this.addCommand({
      id: "preview-policy-sync",
      name: "Preview AI policy sync",
      callback: () => {
        void this.openSyncPreviewModal();
      },
    });

    this.addCommand({
      id: "copy-mcp-policy-json",
      name: "Copy MCP boundary policy JSON",
      callback: () => {
        void this.copyMcpPolicyJson();
      },
    });

    this.addCommand({
      id: "scan-exposed-secrets",
      name: "Scan readable zones for exposed secrets",
      callback: () => {
        void (async () => {
          await this.scanReadableZonesForSecrets(true);
          await this.activateDashboardView();
          await this.refreshDashboardViews();
        })();
      },
    });

    this.addCommand({
      id: "inspect-active-note-zone",
      name: "Show active note zone",
      checkCallback: (checking) => {
        const active = this.app.workspace.getActiveFile();
        if (!active) return false;
        if (!checking) {
          const resolved = this.resolveFileZone(active);
          const meta = ZONE_METADATA[resolved.zone];
          new Notice(
            `${active.name}: ${meta.label} (${resolved.source}: ${resolved.matchedPattern})`
          );
        }
        return true;
      },
    });

    for (const zone of ZONE_ORDER) {
      const meta = ZONE_METADATA[zone];
      this.addCommand({
        id: `set-active-note-zone-${zone}`,
        name: `Set active note frontmatter zone to ${meta.label}`,
        checkCallback: (checking) => {
          const active = this.app.workspace.getActiveFile();
          if (!active || active.extension !== "md") return false;
          if (!checking) {
            void this.setNoteFrontmatterZone(active, zone);
          }
          return true;
        },
      });
    }
  }

  private registerContextMenus(): void {
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file: TAbstractFile) => {
        if (file instanceof TFolder && file.path.length > 0) {
          this.appendFolderMenuItems(menu, file);
        } else if (file instanceof TFile && file.extension === "md") {
          this.appendFileMenuItems(menu, file);
        }
      })
    );
  }

  private appendFolderMenuItems(menu: Menu, folder: TFolder): void {
    const existing = getDirectFolderRule(this.settings.folderRules, folder.path);

    menu.addSeparator();
    for (const zone of ZONE_ORDER) {
      const meta = ZONE_METADATA[zone];
      const isActive = existing?.zone === zone;
      menu.addItem((item) => {
        item
          .setTitle(
            isActive
              ? `AgentFence: ${meta.label} (active)`
              : `AgentFence: Set folder as ${meta.label}`
          )
          .setIcon(meta.icon)
          .onClick(() => {
            void (async () => {
              this.settings.folderRules = upsertFolderRule(
                this.settings.folderRules,
                folder.path,
                zone,
                existing?.note
              );
              await this.saveSettingsAndMaybeSync();
              await this.primeGuardedSnapshots();
              new Notice(`Set ${folder.path}/ to ${meta.label}.`);
            })();
          });
      });
    }

    if (existing) {
      menu.addItem((item) => {
        item
          .setTitle("AgentFence: Clear folder rule")
          .setIcon("x")
          .onClick(() => {
            void (async () => {
              this.settings.folderRules = removeFolderRule(
                this.settings.folderRules,
                folder.path
              );
              await this.saveSettingsAndMaybeSync();
              new Notice(`Cleared AgentFence rule for ${folder.path}/.`);
            })();
          });
      });
    }
  }

  private appendFileMenuItems(menu: Menu, file: TFile): void {
    menu.addSeparator();
    for (const zone of ZONE_ORDER) {
      const meta = ZONE_METADATA[zone];
      menu.addItem((item) => {
        item
          .setTitle(`AgentFence: Mark note as ${meta.label}`)
          .setIcon(meta.icon)
          .onClick(() => {
            void this.setNoteFrontmatterZone(file, zone);
          });
      });
    }
  }

  public async setNoteFrontmatterZone(file: TFile, zone: ZoneType): Promise<void> {
    const key = this.settings.frontmatterKey.trim() || "agent_zone";
    this.guardEngine.markInternalEdit(file.path);
    await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
      fm[key] = zone;
    });
    this.updateStatusBar();
    new Notice(`Marked ${file.basename} as ${ZONE_METADATA[zone].label}.`);
  }

  private registerVaultWatchers(): void {
    // Mark edits performed inside Obsidian's editor as trusted human edits
    this.registerEvent(
      this.app.workspace.on("editor-change", (_editor, info) => {
        const file =
          info instanceof MarkdownView ? info.file : info?.file ?? null;
        if (file) {
          this.guardEngine.markInternalEdit(file.path);
        }
      })
    );

    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        this.updateStatusBar();
        const active = this.app.workspace.getActiveFile();
        if (active && active.extension === "md") {
          const resolution = this.resolveFileZone(active);
          if (
            this.guardEngine.isZoneGuarded(resolution) &&
            this.guardEngine.getSnapshot(active.path) === undefined
          ) {
            void this.app.vault.cachedRead(active).then((content) => {
              this.guardEngine.recordSnapshot(active.path, content);
            });
          }
        }
      })
    );

    this.registerEvent(
      this.app.vault.on("modify", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        void this.handleVaultModify(file);
      })
    );

    this.registerEvent(
      this.app.vault.on("create", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        void this.handleVaultCreate(file);
      })
    );

    this.registerEvent(
      this.app.vault.on("delete", (file) => {
        if (!(file instanceof TFile) || file.extension !== "md") return;
        this.handleVaultDelete(file);
      })
    );

    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile) {
          const prev = this.guardEngine.getSnapshot(oldPath);
          this.guardEngine.removeSnapshot(oldPath);
          if (prev !== undefined) {
            this.guardEngine.recordSnapshot(file.path, prev);
          }
        }
        this.explorerDecorator.refresh();
        this.updateStatusBar();
      })
    );
  }

  private async handleVaultModify(file: TFile): Promise<void> {
    if (!this.settings.guard.enabled) return;

    const resolution = this.resolveFileZone(file);
    if (!this.guardEngine.isZoneGuarded(resolution)) return;

    let content: string;
    try {
      content = await this.app.vault.read(file);
    } catch {
      return;
    }

    const event = this.guardEngine.evaluateModification(
      file.path,
      content,
      resolution
    );
    if (!event) return;

    await this.handleViolationDetected(event);
  }

  private async handleVaultCreate(file: TFile): Promise<void> {
    if (!this.settings.guard.enabled) return;
    if (!this.app.workspace.layoutReady) return;

    const resolution = this.resolveFileZone(file);
    if (!this.guardEngine.isZoneGuarded(resolution)) return;

    // If user just created a note interactively, Obsidian typically opens it right away
    const activeFile = this.app.workspace.getActiveFile();
    if (activeFile && activeFile.path === file.path) {
      try {
        const content = await this.app.vault.read(file);
        this.guardEngine.recordSnapshot(file.path, content);
      } catch {
        // Ignore read error
      }
      return;
    }

    let content = "";
    try {
      content = await this.app.vault.read(file);
    } catch {
      // Ignore read error
    }

    const event = this.guardEngine.evaluateCreation(
      file.path,
      content,
      resolution
    );
    if (!event) return;

    await this.handleViolationDetected(event);
  }

  private handleVaultDelete(file: TFile): void {
    if (!this.settings.guard.enabled) return;

    const resolution = this.resolveFileZone(file);
    if (!this.guardEngine.isZoneGuarded(resolution)) {
      this.guardEngine.removeSnapshot(file.path);
      return;
    }

    const event = this.guardEngine.evaluateDeletion(file.path, resolution);
    if (!event) return;

    void this.handleViolationDetected(event);
  }

  private async handleViolationDetected(event: ViolationEvent): Promise<void> {
    const shouldAutoRevert =
      this.settings.guard.autoRevertSanctuary &&
      event.zone === "sanctuary" &&
      event.kind === "modified" &&
      event.beforeContent !== null;

    if (shouldAutoRevert && event.beforeContent !== null) {
      const targetFile = this.app.vault.getAbstractFileByPath(event.path);
      if (targetFile instanceof TFile) {
        this.guardEngine.markInternalEdit(event.path);
        await this.app.vault.modify(targetFile, event.beforeContent);
        this.guardEngine.markViolationStatus(event.id, "auto-reverted");
        new Notice(
          `AgentFence auto-reverted external edit to Sanctuary note: ${event.path}`,
          8000
        );
      }
    } else {
      const meta = ZONE_METADATA[event.zone];
      const fragment = createFragment((frag) => {
        frag.createSpan({
          text: `AgentFence alert: external ${event.kind} in ${meta.label} (${event.path}). `,
        });
        const reviewLink = frag.createEl("a", {
          text: "Inspect",
          href: "#",
        });
        reviewLink.addEventListener("click", (evt) => {
          evt.preventDefault();
          this.openViolationModal(event);
        });
      });
      new Notice(fragment, 10000);
    }

    this.updateStatusBar();
    await this.refreshDashboardViews();
  }

  private ensureConfigDirProtected(paths: string[]): string[] {
    const configDir = normalizeVaultPath(this.app.vault.configDir);
    const normalized = paths.map(normalizeVaultPath).filter((p) => p.length > 0);
    if (configDir && !normalized.includes(configDir)) {
      return [configDir, ...normalized];
    }
    return normalized;
  }
}
