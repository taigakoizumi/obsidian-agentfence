import {
  App,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  TFolder,
  type IconName,
  type SettingDefinitionItem,
} from "obsidian";
import { ZONE_METADATA, ZONE_ORDER } from "../constants";
import {
  normalizeVaultPath,
  removeFolderRule,
  sortFolderRules,
  upsertFolderRule,
} from "../core/zoneResolver";
import type AgentFencePlugin from "../main";
import type { ZoneType } from "../types";

const ZONE_OPTIONS: Record<string, string> = {
  sanctuary: ZONE_METADATA.sanctuary.label,
  reference: ZONE_METADATA.reference.label,
  sandbox: ZONE_METADATA.sandbox.label,
};

function parseCsv(raw: string): string[] {
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

class AddFolderRuleModal extends Modal {
  private folderPath = "";
  private zone: ZoneType = "sanctuary";
  private note = "";

  constructor(
    app: App,
    private onSubmit: (path: string, zone: ZoneType, note: string) => Promise<void>
  ) {
    super(app);
  }

  public onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    this.setTitle("Add folder rule");

    const datalistId = "agentfence-modal-folder-suggestions";
    const datalist = contentEl.createEl("datalist", {
      attr: { id: datalistId },
    });
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder && f.path.length > 0)
      .map((f) => f.path)
      .sort((a, b) => a.localeCompare(b));

    for (const folder of folders) {
      datalist.createEl("option", { attr: { value: folder } });
    }

    new Setting(contentEl)
      .setName("Folder path")
      .setDesc("Vault-relative folder path without leading or trailing slashes.")
      .addText((text) => {
        text.setPlaceholder("Private/Journal");
        text.inputEl.setAttribute("list", datalistId);
        text.onChange((value) => {
          this.folderPath = value;
        });
      });

    new Setting(contentEl)
      .setName("Zone")
      .setDesc("Access level granted to AI agents inside this folder.")
      .addDropdown((dropdown) => {
        for (const z of ZONE_ORDER) {
          dropdown.addOption(z, ZONE_METADATA[z].label);
        }
        dropdown.setValue(this.zone).onChange((value) => {
          this.zone = value as ZoneType;
        });
      });

    new Setting(contentEl)
      .setName("Agent note")
      .setDesc("Optional explanation included in generated AGENTS.md and CLAUDE.md files.")
      .addText((text) => {
        text.setPlaceholder("Personal notes written by human");
        text.onChange((value) => {
          this.note = value;
        });
      });

    const footerEl = contentEl.createDiv({ cls: "agentfence-modal-footer" });
    const cancelBtn = footerEl.createEl("button", { text: "Cancel" });
    cancelBtn.addEventListener("click", () => this.close());

    const addBtn = footerEl.createEl("button", {
      text: "Add rule",
      cls: "mod-cta",
    });
    addBtn.addEventListener("click", () => {
      void (async () => {
        const cleaned = normalizeVaultPath(this.folderPath);
        if (!cleaned) {
          new Notice("Enter a valid folder path.");
          return;
        }
        await this.onSubmit(cleaned, this.zone, this.note);
        this.close();
      })();
    });
  }

  public onClose(): void {
    this.contentEl.empty();
  }
}

export class AgentFenceSettingTab extends PluginSettingTab {
  public icon: IconName = "shield";

  constructor(
    app: App,
    private plugin: AgentFencePlugin
  ) {
    super(app, plugin);
  }

  public getSettingDefinitions(): SettingDefinitionItem[] {
    const sortedRules = sortFolderRules(this.plugin.settings.folderRules);

    return [
      {
        name: "Default zone for unlisted folders",
        desc: "Zone applied to notes that do not match any folder, tag, or frontmatter rule.",
        control: {
          type: "dropdown",
          key: "defaultZone",
          options: ZONE_OPTIONS,
        },
      },
      {
        name: "Auto-sync policy files on rule change",
        desc: "Automatically update enabled instruction and ignore files whenever zone rules change.",
        control: {
          type: "toggle",
          key: "autoSyncOnRuleChange",
        },
      },
      {
        name: "Show file explorer zone badges",
        desc: "Display subtle LOCK, READ, and EDIT badges next to configured folders.",
        control: {
          type: "toggle",
          key: "showExplorerBadges",
        },
      },
      {
        name: "Show active zone in status bar",
        desc: "Show the current note's resolved zone and open alert count in the status bar.",
        control: {
          type: "toggle",
          key: "showStatusBar",
        },
      },
      {
        type: "list",
        heading: "Folder zone rules",
        emptyState:
          "No folder rules configured. Add a folder here or right-click any folder in the file explorer.",
        addItem: {
          name: "Add folder rule",
          action: () => {
            new AddFolderRuleModal(this.app, async (path, zone, note) => {
              this.plugin.settings.folderRules = upsertFolderRule(
                this.plugin.settings.folderRules,
                path,
                zone,
                note
              );
              await this.plugin.saveSettingsAndMaybeSync();
              await this.plugin.primeGuardedSnapshots();
              this.update();
            }).open();
          },
        },
        onDelete: (index) => {
          const target = sortedRules[index];
          if (!target) return;
          void (async () => {
            this.plugin.settings.folderRules = removeFolderRule(
              this.plugin.settings.folderRules,
              target.path
            );
            await this.plugin.saveSettingsAndMaybeSync();
            this.update();
          })();
        },
        items: sortedRules.map((rule) => ({
          name: `${rule.path}/`,
          desc: rule.note ?? ZONE_METADATA[rule.zone].agentAccessSummary,
          control: {
            type: "dropdown",
            key: `folderRule:${rule.path}`,
            options: ZONE_OPTIONS,
          },
        })),
      },
      {
        type: "group",
        heading: "Note overrides and system locks",
        items: [
          {
            name: "Frontmatter override key",
            desc: "YAML property that overrides a single note's zone (Sanctuary, Reference, or Sandbox).",
            control: {
              type: "text",
              key: "frontmatterKey",
              placeholder: "agent_zone",
            },
          },
          {
            name: "Sanctuary tags",
            desc: "Comma-separated tags that lock a note into the Sanctuary zone.",
            control: {
              type: "text",
              key: "sanctuaryTags",
              placeholder: "#private, #personal",
            },
          },
          {
            name: "Reference tags",
            desc: "Comma-separated tags that mark a note as read-only Reference.",
            control: {
              type: "text",
              key: "referenceTags",
              placeholder: "#evergreen, #docs",
            },
          },
          {
            name: "Sandbox tags",
            desc: "Comma-separated tags that mark a note as AI-editable Sandbox.",
            control: {
              type: "text",
              key: "sandboxTags",
              placeholder: "#draft, #staging",
            },
          },
          {
            name: "Protected system paths",
            desc: "Comma-separated system directories always locked as Sanctuary.",
            control: {
              type: "text",
              key: "protectedSystemPaths",
              placeholder: `${this.app.vault.configDir}, .trash, .git`,
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Policy file synchronization",
        items: [
          {
            name: "Sync AGENTS.md",
            desc: "Cross-agent boundary and schema instructions for Codex, Cursor, and MCP tools.",
            control: {
              type: "toggle",
              key: "syncTargets.agentsMd",
            },
          },
          {
            name: "Sync CLAUDE.md",
            desc: "Vault boundary and schema instructions for Claude Code and Claudian.",
            control: {
              type: "toggle",
              key: "syncTargets.claudeMd",
            },
          },
          {
            name: "Sync GEMINI.md",
            desc: "Vault boundary and schema instructions for Gemini agents and MCP tools.",
            control: {
              type: "toggle",
              key: "syncTargets.geminiMd",
            },
          },
          {
            name: "Sync .cursor/rules/agentfence.mdc",
            desc: "Always-apply Cursor MDC rule file with zone boundaries and Bases schemas.",
            control: {
              type: "toggle",
              key: "syncTargets.cursorRulesMdc",
            },
          },
          {
            name: "Sync .github/copilot-instructions.md",
            desc: "Vault boundary and schema instructions for GitHub Copilot and VS Code agents.",
            control: {
              type: "toggle",
              key: "syncTargets.copilotInstructionsMd",
            },
          },
          {
            name: "Sync .cursorignore",
            desc: "Exclude Sanctuary and protected system paths from Cursor indexing.",
            control: {
              type: "toggle",
              key: "syncTargets.cursorIgnore",
            },
          },
          {
            name: "Sync .claudeignore",
            desc: "Exclude Sanctuary and protected system paths from Claude scanning.",
            control: {
              type: "toggle",
              key: "syncTargets.claudeIgnore",
            },
          },
          {
            name: "Sync .geminiignore",
            desc: "Exclude Sanctuary and protected system paths from Gemini scanning.",
            control: {
              type: "toggle",
              key: "syncTargets.geminiIgnore",
            },
          },
          {
            name: "Sync .claude/settings.json deny rules",
            desc: "Merge Read, Edit, and Write permissions.deny rules for Sanctuary and Reference folders.",
            control: {
              type: "toggle",
              key: "syncTargets.claudeSettingsJson",
            },
          },
          {
            name: "Include Bases (.base) schema summaries",
            desc: "Scan non-Sanctuary .base files and inject expected frontmatter properties into AGENTS.md and CLAUDE.md.",
            control: {
              type: "toggle",
              key: "includeBasesSchemas",
            },
          },
          {
            name: "Instruction line budget",
            desc: "Soft maximum lines for the managed instruction block to prevent prompt drift (recommended: 100-180).",
            control: {
              type: "slider",
              key: "maxGeneratedLines",
              min: 60,
              max: 200,
              step: 10,
            },
          },
          {
            name: "Custom vault conventions",
            desc: "Extra Markdown bullets appended inside the managed block of AGENTS.md and CLAUDE.md.",
            control: {
              type: "textarea",
              key: "customGuidelines",
              rows: 4,
            },
          },
          {
            name: "Run policy sync",
            desc: "Preview generated changes or write all enabled policy files now.",
            render: (setting) => {
              setting
                .addButton((btn) =>
                  btn.setButtonText("Preview").onClick(() => {
                    void this.plugin.openSyncPreviewModal();
                  })
                )
                .addButton((btn) =>
                  btn
                    .setButtonText("Sync now")
                    .setCta()
                    .onClick(() => {
                      void this.plugin.syncPolicyFiles(true);
                    })
                );
            },
          },
        ],
      },
      {
        type: "group",
        heading: "Sanctuary guard",
        items: [
          {
            name: "Enable Sanctuary guard",
            desc: "Monitor protected zones for modifications made outside the Obsidian editor.",
            control: {
              type: "toggle",
              key: "guard.enabled",
            },
          },
          {
            name: "Guard Sanctuary zone",
            desc: "Raise alerts when external tools edit, create, or delete notes in Sanctuary.",
            control: {
              type: "toggle",
              key: "guard.guardSanctuary",
            },
          },
          {
            name: "Guard Reference zone",
            desc: "Raise alerts when external tools modify or delete read-only Reference notes.",
            control: {
              type: "toggle",
              key: "guard.guardReference",
            },
          },
          {
            name: "Auto-revert Sanctuary edits",
            desc: "Automatically restore Sanctuary files on external edit while keeping the rejected diff in alert history.",
            control: {
              type: "toggle",
              key: "guard.autoRevertSanctuary",
            },
          },
        ],
      },
    ];
  }

  public getControlValue(key: string): unknown {
    const s = this.plugin.settings;

    if (key.startsWith("folderRule:")) {
      const folderPath = key.slice("folderRule:".length);
      return (
        s.folderRules.find((r) => normalizeVaultPath(r.path) === folderPath)?.zone ??
        s.defaultZone
      );
    }

    switch (key) {
      case "defaultZone":
        return s.defaultZone;
      case "autoSyncOnRuleChange":
        return s.autoSyncOnRuleChange;
      case "showExplorerBadges":
        return s.showExplorerBadges;
      case "showStatusBar":
        return s.showStatusBar;
      case "frontmatterKey":
        return s.frontmatterKey;
      case "sanctuaryTags":
        return s.sanctuaryTags.join(", ");
      case "referenceTags":
        return s.referenceTags.join(", ");
      case "sandboxTags":
        return s.sandboxTags.join(", ");
      case "protectedSystemPaths":
        return s.protectedSystemPaths.join(", ");
      case "syncTargets.agentsMd":
        return s.syncTargets.agentsMd;
      case "syncTargets.claudeMd":
        return s.syncTargets.claudeMd;
      case "syncTargets.geminiMd":
        return s.syncTargets.geminiMd;
      case "syncTargets.cursorRulesMdc":
        return s.syncTargets.cursorRulesMdc;
      case "syncTargets.copilotInstructionsMd":
        return s.syncTargets.copilotInstructionsMd;
      case "syncTargets.cursorIgnore":
        return s.syncTargets.cursorIgnore;
      case "syncTargets.claudeIgnore":
        return s.syncTargets.claudeIgnore;
      case "syncTargets.geminiIgnore":
        return s.syncTargets.geminiIgnore;
      case "syncTargets.claudeSettingsJson":
        return s.syncTargets.claudeSettingsJson;
      case "includeBasesSchemas":
        return s.includeBasesSchemas;
      case "maxGeneratedLines":
        return s.maxGeneratedLines;
      case "customGuidelines":
        return s.customGuidelines;
      case "guard.enabled":
        return s.guard.enabled;
      case "guard.guardSanctuary":
        return s.guard.guardSanctuary;
      case "guard.guardReference":
        return s.guard.guardReference;
      case "guard.autoRevertSanctuary":
        return s.guard.autoRevertSanctuary;
      default:
        return undefined;
    }
  }

  public async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings;

    if (key.startsWith("folderRule:")) {
      const folderPath = key.slice("folderRule:".length);
      const existing = s.folderRules.find(
        (r) => normalizeVaultPath(r.path) === folderPath
      );
      s.folderRules = upsertFolderRule(
        s.folderRules,
        folderPath,
        value as ZoneType,
        existing?.note
      );
      await this.plugin.saveSettingsAndMaybeSync();
      await this.plugin.primeGuardedSnapshots();
      this.update();
      return;
    }

    switch (key) {
      case "defaultZone":
        s.defaultZone = value as ZoneType;
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "autoSyncOnRuleChange":
        s.autoSyncOnRuleChange = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "showExplorerBadges":
        s.showExplorerBadges = Boolean(value);
        await this.plugin.saveSettings();
        this.plugin.explorerDecorator.refresh();
        break;
      case "showStatusBar":
        s.showStatusBar = Boolean(value);
        await this.plugin.saveSettings();
        this.plugin.updateStatusBar();
        break;
      case "frontmatterKey":
        s.frontmatterKey = String(value).trim();
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "sanctuaryTags":
        s.sanctuaryTags = parseCsv(String(value));
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "referenceTags":
        s.referenceTags = parseCsv(String(value));
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "sandboxTags":
        s.sandboxTags = parseCsv(String(value));
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "protectedSystemPaths":
        s.protectedSystemPaths = parseCsv(String(value));
        await this.plugin.saveSettingsAndMaybeSync();
        break;
      case "syncTargets.agentsMd":
        s.syncTargets.agentsMd = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.claudeMd":
        s.syncTargets.claudeMd = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.geminiMd":
        s.syncTargets.geminiMd = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.cursorRulesMdc":
        s.syncTargets.cursorRulesMdc = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.copilotInstructionsMd":
        s.syncTargets.copilotInstructionsMd = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.cursorIgnore":
        s.syncTargets.cursorIgnore = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.claudeIgnore":
        s.syncTargets.claudeIgnore = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.geminiIgnore":
        s.syncTargets.geminiIgnore = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "syncTargets.claudeSettingsJson":
        s.syncTargets.claudeSettingsJson = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "includeBasesSchemas":
        s.includeBasesSchemas = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "maxGeneratedLines":
        s.maxGeneratedLines = Number(value);
        await this.plugin.saveSettings();
        break;
      case "customGuidelines":
        s.customGuidelines = String(value);
        await this.plugin.saveSettings();
        break;
      case "guard.enabled":
        s.guard.enabled = Boolean(value);
        await this.plugin.saveSettings();
        if (s.guard.enabled) {
          await this.plugin.primeGuardedSnapshots();
        }
        break;
      case "guard.guardSanctuary":
        s.guard.guardSanctuary = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "guard.guardReference":
        s.guard.guardReference = Boolean(value);
        await this.plugin.saveSettings();
        break;
      case "guard.autoRevertSanctuary":
        s.guard.autoRevertSanctuary = Boolean(value);
        await this.plugin.saveSettings();
        break;
    }
  }
}
