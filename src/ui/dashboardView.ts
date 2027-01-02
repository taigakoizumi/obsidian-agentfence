import { ItemView, Notice, TFile, WorkspaceLeaf, setIcon } from "obsidian";
import { VIEW_TYPE_DASHBOARD, ZONE_METADATA, ZONE_ORDER } from "../constants";
import {
  removeFolderRule,
  resolveZone,
  sortFolderRules,
  upsertFolderRule,
} from "../core/zoneResolver";
import type AgentFencePlugin from "../main";
import type { BaseSchemaSummary, SyncStatusItem, ZoneType } from "../types";

export class AgentFenceDashboardView extends ItemView {
  private statuses: SyncStatusItem[] = [];
  private bases: BaseSchemaSummary[] = [];
  private testPathQuery = "";
  private isLoading = false;

  constructor(
    leaf: WorkspaceLeaf,
    private plugin: AgentFencePlugin
  ) {
    super(leaf);
  }

  public getViewType(): string {
    return VIEW_TYPE_DASHBOARD;
  }

  public getDisplayText(): string {
    return "AgentFence";
  }

  public getIcon(): string {
    return "shield";
  }

  public async onOpen(): Promise<void> {
    await this.refresh();
  }

  public async refresh(): Promise<void> {
    if (this.isLoading) return;
    this.isLoading = true;
    try {
      const [result] = await Promise.all([
        this.plugin.syncService.getSyncStatuses(this.plugin.settings),
        this.plugin.scanReadableZonesForSecrets(false),
      ]);
      this.statuses = result.statuses;
      this.bases = result.bases;
      this.render();
    } finally {
      this.isLoading = false;
    }
  }

  public render(): void {
    const container = this.contentEl;
    container.empty();
    container.addClass("agentfence-dashboard");

    this.renderHeader(container);
    this.renderZoneOverview(container);
    this.renderQuickZoneTester(container);
    this.renderViolationsSection(container);
    this.renderExposedSecretsSection(container);
    this.renderSyncTargetsSection(container);
    this.renderFolderRulesSection(container);
    this.renderBasesSection(container);
  }

  private renderExposedSecretsSection(container: HTMLElement): void {
    const findings = this.plugin.exposedSecrets;
    const section = container.createDiv({ cls: "agentfence-section" });
    const headingRow = section.createDiv({ cls: "agentfence-section-heading" });
    headingRow.createEl("h5", {
      text:
        findings.length > 0
          ? `Exposed secrets (${findings.length})`
          : "Secret exposure scan",
    });

    const scanBtn = headingRow.createEl("button", {
      text: "Scan now",
      cls: "agentfence-link-btn",
    });
    scanBtn.addEventListener("click", () => {
      void (async () => {
        await this.plugin.scanReadableZonesForSecrets(true);
        this.render();
      })();
    });

    if (findings.length === 0) {
      const okBox = section.createDiv({ cls: "agentfence-ok-banner" });
      const iconEl = okBox.createSpan();
      setIcon(iconEl, "shield-check");
      okBox.createSpan({
        text: "No exposed API keys or tokens detected in Reference/Sandbox notes.",
      });
      return;
    }

    const list = section.createDiv({ cls: "agentfence-list" });
    for (const finding of findings.slice(0, 10)) {
      const row = list.createDiv({ cls: "agentfence-list-item is-alert" });
      const main = row.createDiv({ cls: "agentfence-list-main" });

      const titleRow = main.createDiv({ cls: "agentfence-secret-title-row" });
      titleRow.createSpan({
        text: `${finding.path}:${finding.line}`,
        cls: "agentfence-item-title",
      });
      titleRow.createSpan({
        text: ZONE_METADATA[finding.zone].badgeText,
        cls: `agentfence-pill agentfence-zone-${finding.zone}`,
      });

      main.createDiv({
        text: `${finding.secretType} · ${finding.redactedMatch}`,
        cls: "agentfence-muted agentfence-small agentfence-mono",
      });

      const controls = row.createDiv({ cls: "agentfence-inline-controls" });
      const openBtn = controls.createEl("button", {
        text: "Open",
      });
      openBtn.addEventListener("click", () => {
        const target = this.app.vault.getAbstractFileByPath(finding.path);
        if (target instanceof TFile) {
          void this.app.workspace.getLeaf(false).openFile(target);
        }
      });

      const lockBtn = controls.createEl("button", {
        text: "Lock",
        cls: "mod-cta",
        attr: { title: "Move this note to the Sanctuary zone" },
      });
      lockBtn.addEventListener("click", () => {
        void this.plugin.lockNoteAsSanctuary(finding.path);
      });
    }

    if (findings.length > 10) {
      section.createDiv({
        text: `Showing 10 of ${findings.length} potential secrets in AI-readable zones.`,
        cls: "agentfence-muted agentfence-small",
      });
    }
  }

  private renderQuickZoneTester(container: HTMLElement): void {
    const section = container.createDiv({ cls: "agentfence-section" });
    section.createEl("h5", { text: "Quick path tester" });

    const input = section.createEl("input", {
      type: "text",
      placeholder: "Test any vault path (e.g. Private/Diary.md)",
      cls: "agentfence-search-input",
    });
    input.value = this.testPathQuery;

    const resultEl = section.createDiv({ cls: "agentfence-tester-result" });

    const renderResult = () => {
      resultEl.empty();
      const q = this.testPathQuery.trim();
      if (!q) {
        resultEl.createSpan({
          text: "Enter a note or folder path to inspect effective agent permissions.",
          cls: "agentfence-muted agentfence-small",
        });
        return;
      }
      const res = resolveZone(q, this.plugin.settings);
      const meta = ZONE_METADATA[res.zone];
      resultEl.createSpan({
        text: meta.label,
        cls: `agentfence-pill agentfence-zone-${res.zone}`,
      });
      resultEl.createSpan({
        text: `${meta.agentAccessSummary} (${res.source}: ${res.matchedPattern})`,
        cls: "agentfence-muted agentfence-small",
      });
    };

    input.addEventListener("input", () => {
      this.testPathQuery = input.value;
      renderResult();
    });

    renderResult();
  }

  private renderHeader(container: HTMLElement): void {
    const header = container.createDiv({ cls: "agentfence-dash-header" });
    const titleGroup = header.createDiv({ cls: "agentfence-dash-title-group" });
    const iconEl = titleGroup.createSpan({ cls: "agentfence-dash-icon" });
    setIcon(iconEl, "shield");
    titleGroup.createEl("h4", { text: "AgentFence" });

    const actions = header.createDiv({ cls: "agentfence-dash-actions" });

    const previewBtn = actions.createEl("button", { text: "Preview" });
    previewBtn.addEventListener("click", () => {
      void this.plugin.openSyncPreviewModal();
    });

    const mcpBtn = actions.createEl("button", { text: "Copy MCP JSON" });
    mcpBtn.addEventListener("click", () => {
      void this.plugin.copyMcpPolicyJson();
    });

    const syncBtn = actions.createEl("button", {
      text: "Sync now",
      cls: "mod-cta",
    });
    syncBtn.addEventListener("click", () => {
      void (async () => {
        await this.plugin.syncPolicyFiles(true);
        await this.refresh();
      })();
    });

    const refreshBtn = actions.createEl("button", {
      attr: { "aria-label": "Refresh dashboard" },
    });
    setIcon(refreshBtn, "refresh-cw");
    refreshBtn.addEventListener("click", () => {
      void this.refresh();
    });
  }

  private renderZoneOverview(container: HTMLElement): void {
    const stats = this.plugin.computeVaultZoneStats(this.bases.length);
    const section = container.createDiv({ cls: "agentfence-section" });
    section.createEl("h5", { text: "Vault boundaries" });

    const grid = section.createDiv({ cls: "agentfence-stat-grid" });
    const cards: Array<{ zone: ZoneType; count: number }> = [
      { zone: "sanctuary", count: stats.sanctuaryFiles },
      { zone: "reference", count: stats.referenceFiles },
      { zone: "sandbox", count: stats.sandboxFiles },
    ];

    for (const item of cards) {
      const meta = ZONE_METADATA[item.zone];
      const card = grid.createDiv({
        cls: `agentfence-stat-card agentfence-zone-${item.zone}`,
      });
      const top = card.createDiv({ cls: "agentfence-stat-top" });
      const iconSpan = top.createSpan();
      setIcon(iconSpan, meta.icon);
      top.createSpan({ text: meta.shortLabel });

      card.createDiv({
        text: String(item.count),
        cls: "agentfence-stat-value",
      });
      card.createDiv({
        text: "Notes",
        cls: "agentfence-stat-sub",
      });
    }

    if (stats.totalFiles > 0) {
      const bar = section.createDiv({ cls: "agentfence-ratio-bar" });
      const sPct = (stats.sanctuaryFiles / stats.totalFiles) * 100;
      const rPct = (stats.referenceFiles / stats.totalFiles) * 100;
      const bPct = (stats.sandboxFiles / stats.totalFiles) * 100;

      if (sPct > 0) {
        const seg = bar.createDiv({ cls: "agentfence-ratio-seg is-sanctuary" });
        seg.style.width = `${sPct}%`;
      }
      if (rPct > 0) {
        const seg = bar.createDiv({ cls: "agentfence-ratio-seg is-reference" });
        seg.style.width = `${rPct}%`;
      }
      if (bPct > 0) {
        const seg = bar.createDiv({ cls: "agentfence-ratio-seg is-sandbox" });
        seg.style.width = `${bPct}%`;
      }
    }

    const defaultMeta = ZONE_METADATA[this.plugin.settings.defaultZone];
    section.createDiv({
      text: `Default for unlisted folders: ${defaultMeta.label}`,
      cls: "agentfence-muted agentfence-small",
    });
  }

  private renderViolationsSection(container: HTMLElement): void {
    const violations = this.plugin.guardEngine.getViolations();
    const openCount = violations.filter((v) => v.status === "open").length;

    const section = container.createDiv({ cls: "agentfence-section" });
    const headingRow = section.createDiv({ cls: "agentfence-section-heading" });
    headingRow.createEl("h5", {
      text: openCount > 0 ? `Guard alerts (${openCount} open)` : "Sanctuary guard",
    });

    if (violations.some((v) => v.status !== "open")) {
      const clearBtn = headingRow.createEl("button", {
        text: "Clear resolved",
        cls: "agentfence-link-btn",
      });
      clearBtn.addEventListener("click", () => {
        this.plugin.guardEngine.clearResolvedViolations();
        this.plugin.updateStatusBar();
        this.render();
      });
    }

    if (!this.plugin.settings.guard.enabled) {
      section.createDiv({
        text: "Guard monitoring is currently paused in settings.",
        cls: "agentfence-muted agentfence-small",
      });
      return;
    }

    if (violations.length === 0) {
      const okBox = section.createDiv({ cls: "agentfence-ok-banner" });
      const iconEl = okBox.createSpan();
      setIcon(iconEl, "check-circle");
      okBox.createSpan({
        text: "No unintended external modifications detected.",
      });
      return;
    }

    const list = section.createDiv({ cls: "agentfence-list" });
    for (const event of violations.slice(0, 8)) {
      const row = list.createDiv({
        cls: `agentfence-list-item ${event.status === "open" ? "is-alert" : ""}`,
      });
      const main = row.createDiv({ cls: "agentfence-list-main" });
      main.createDiv({ text: event.path, cls: "agentfence-item-title" });
      main.createDiv({
        text: `${ZONE_METADATA[event.zone].label} · ${event.kind} (+${event.addedLines}/-${event.removedLines}) · ${event.status}`,
        cls: "agentfence-muted agentfence-small",
      });

      const inspectBtn = row.createEl("button", {
        text: event.status === "open" ? "Review" : "View",
      });
      inspectBtn.addEventListener("click", () => {
        this.plugin.openViolationModal(event);
      });
    }
  }

  private renderSyncTargetsSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: "agentfence-section" });
    const headingRow = section.createDiv({ cls: "agentfence-section-heading" });
    headingRow.createEl("h5", { text: "Policy files" });

    if (this.plugin.settings.lastSyncedAt) {
      headingRow.createSpan({
        text: `Synced ${new Date(this.plugin.settings.lastSyncedAt).toLocaleTimeString()}`,
        cls: "agentfence-muted agentfence-small",
      });
    }

    const list = section.createDiv({ cls: "agentfence-list" });
    for (const item of this.statuses) {
      const row = list.createDiv({ cls: "agentfence-list-item" });
      const main = row.createDiv({ cls: "agentfence-list-main" });
      main.createDiv({ text: item.path, cls: "agentfence-item-title" });
      main.createDiv({
        text: item.purpose,
        cls: "agentfence-muted agentfence-small",
      });

      const statusText = !item.enabled
        ? "Off"
        : item.inSync
        ? `Synced (${item.lineCount}L)`
        : item.exists
        ? "Out of sync"
        : "Not created";
      const statusCls = !item.enabled
        ? ""
        : item.inSync
        ? "is-synced"
        : "is-changed";

      row.createSpan({
        text: statusText,
        cls: `agentfence-pill ${statusCls}`,
      });
    }
  }

  private renderFolderRulesSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: "agentfence-section" });
    section.createEl("h5", { text: "Folder rules" });

    const rules = sortFolderRules(this.plugin.settings.folderRules);
    if (rules.length === 0) {
      section.createDiv({
        text: "Right-click any folder in the file explorer to assign a zone.",
        cls: "agentfence-muted agentfence-small",
      });
      return;
    }

    const list = section.createDiv({ cls: "agentfence-list" });
    for (const rule of rules) {
      const row = list.createDiv({ cls: "agentfence-list-item" });
      const main = row.createDiv({ cls: "agentfence-list-main" });
      main.createDiv({ text: `${rule.path}/`, cls: "agentfence-item-title" });
      if (rule.note) {
        main.createDiv({
          text: rule.note,
          cls: "agentfence-muted agentfence-small",
        });
      }

      const controls = row.createDiv({ cls: "agentfence-inline-controls" });
      const select = controls.createEl("select", { cls: "dropdown" });
      for (const z of ZONE_ORDER) {
        const option = select.createEl("option", {
          value: z,
          text: ZONE_METADATA[z].shortLabel,
        });
        if (z === rule.zone) option.selected = true;
      }

      select.addEventListener("change", () => {
        void (async () => {
          const nextZone = select.value as ZoneType;
          this.plugin.settings.folderRules = upsertFolderRule(
            this.plugin.settings.folderRules,
            rule.path,
            nextZone,
            rule.note
          );
          await this.plugin.saveSettingsAndMaybeSync();
          await this.refresh();
        })();
      });

      const delBtn = controls.createEl("button", {
        cls: "agentfence-icon-btn",
        attr: { "aria-label": `Remove rule for ${rule.path}` },
      });
      setIcon(delBtn, "x");
      delBtn.addEventListener("click", () => {
        void (async () => {
          this.plugin.settings.folderRules = removeFolderRule(
            this.plugin.settings.folderRules,
            rule.path
          );
          await this.plugin.saveSettingsAndMaybeSync();
          new Notice(`Removed rule for ${rule.path}/.`);
          await this.refresh();
        })();
      });
    }
  }

  private renderBasesSection(container: HTMLElement): void {
    const section = container.createDiv({ cls: "agentfence-section" });
    section.createEl("h5", {
      text: `Detected Bases schemas (${this.bases.length})`,
    });

    if (!this.plugin.settings.includeBasesSchemas) {
      section.createDiv({
        text: "Bases schema injection is disabled in settings.",
        cls: "agentfence-muted agentfence-small",
      });
      return;
    }

    if (this.bases.length === 0) {
      section.createDiv({
        text: "No non-Sanctuary .base files found in this vault.",
        cls: "agentfence-muted agentfence-small",
      });
      return;
    }

    const list = section.createDiv({ cls: "agentfence-list" });
    for (const base of this.bases) {
      const row = list.createDiv({ cls: "agentfence-list-item" });
      const main = row.createDiv({ cls: "agentfence-list-main" });
      main.createDiv({ text: base.name, cls: "agentfence-item-title" });

      const propPreview =
        base.properties.length > 0
          ? base.properties.map((p) => p.name).join(", ")
          : "No custom properties detected";
      main.createDiv({
        text: propPreview,
        cls: "agentfence-muted agentfence-small",
      });
    }
  }
}
