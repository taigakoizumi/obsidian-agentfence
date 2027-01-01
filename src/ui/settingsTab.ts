import { App, Notice, PluginSettingTab, Setting, TFolder } from "obsidian";
import { ZONE_METADATA, ZONE_ORDER } from "../constants";
import {
  normalizeVaultPath,
  removeFolderRule,
  sortFolderRules,
  upsertFolderRule,
} from "../core/zoneResolver";
import type AgentFencePlugin from "../main";
import type { ZoneType } from "../types";

export class AgentFenceSettingTab extends PluginSettingTab {
  private draftFolderPath = "";
  private draftFolderZone: ZoneType = "sanctuary";
  private draftFolderNote = "";

  constructor(
    app: App,
    private plugin: AgentFencePlugin
  ) {
    super(app, plugin);
  }

  public display(): void {
    const { containerEl } = this;
    containerEl.empty();

    this.renderGeneralSection(containerEl);
    this.renderFolderRulesSection(containerEl);
    this.renderOverridesSection(containerEl);
    this.renderSyncTargetsSection(containerEl);
    this.renderGuardSection(containerEl);
  }

  private renderGeneralSection(containerEl: HTMLElement): void {
    new Setting(containerEl).setName("General").setHeading();

    new Setting(containerEl)
      .setName("Default zone for unlisted folders")
      .setDesc("Zone applied to notes that do not match any folder, tag, or frontmatter rule.")
      .addDropdown((dropdown) => {
        for (const zone of ZONE_ORDER) {
          dropdown.addOption(zone, ZONE_METADATA[zone].label);
        }
        dropdown
          .setValue(this.plugin.settings.defaultZone)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.defaultZone = value as ZoneType;
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          });
      });

    new Setting(containerEl)
      .setName("Auto-sync policy files on rule change")
      .setDesc("Automatically update enabled instruction and ignore files whenever zone rules change.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.autoSyncOnRuleChange)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.autoSyncOnRuleChange = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Show file explorer zone badges")
      .setDesc("Display subtle LOCK, READ, and EDIT badges next to configured folders.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showExplorerBadges)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.showExplorerBadges = value;
              await this.plugin.saveSettings();
              this.plugin.explorerDecorator.refresh();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Show active zone in status bar")
      .setDesc("Show the current note's resolved zone and open alert count in the status bar.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showStatusBar)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.showStatusBar = value;
              await this.plugin.saveSettings();
              this.plugin.updateStatusBar();
            })();
          })
      );
  }

  private renderFolderRulesSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Folder zone rules")
      .setDesc("Deepest matching folder path takes precedence. You can also right-click folders in the file explorer.")
      .setHeading();

    const datalistId = "agentfence-folder-suggestions";
    const datalist = containerEl.createEl("datalist", { attr: { id: datalistId } });
    const folders = this.app.vault
      .getAllLoadedFiles()
      .filter((f): f is TFolder => f instanceof TFolder && f.path.length > 0)
      .map((f) => f.path)
      .sort((a, b) => a.localeCompare(b));

    for (const folderPath of folders) {
      datalist.createEl("option", { attr: { value: folderPath } });
    }

    // Add new folder rule row
    new Setting(containerEl)
      .setName("Add folder rule")
      .setDesc("Specify a vault-relative folder path, zone, and optional note for AI agents.")
      .addText((text) => {
        text.setPlaceholder("e.g. Private/Journal");
        text.setValue(this.draftFolderPath);
        text.inputEl.setAttribute("list", datalistId);
        text.onChange((value) => {
          this.draftFolderPath = value;
        });
      })
      .addDropdown((dropdown) => {
        for (const zone of ZONE_ORDER) {
          dropdown.addOption(zone, ZONE_METADATA[zone].label);
        }
        dropdown
          .setValue(this.draftFolderZone)
          .onChange((value) => {
            this.draftFolderZone = value as ZoneType;
          });
      })
      .addText((text) => {
        text.setPlaceholder("Optional agent note");
        text.setValue(this.draftFolderNote);
        text.onChange((value) => {
          this.draftFolderNote = value;
        });
      })
      .addButton((btn) =>
        btn
          .setButtonText("Add")
          .setCta()
          .onClick(() => {
            void (async () => {
              const cleaned = normalizeVaultPath(this.draftFolderPath);
              if (!cleaned) {
                new Notice("Enter a valid folder path.");
                return;
              }
              this.plugin.settings.folderRules = upsertFolderRule(
                this.plugin.settings.folderRules,
                cleaned,
                this.draftFolderZone,
                this.draftFolderNote
              );
              this.draftFolderPath = "";
              this.draftFolderNote = "";
              await this.plugin.saveSettingsAndMaybeSync();
              this.display();
            })();
          })
      );

    const rules = sortFolderRules(this.plugin.settings.folderRules);
    for (const rule of rules) {
      new Setting(containerEl)
        .setName(`${rule.path}/`)
        .setDesc(rule.note ?? ZONE_METADATA[rule.zone].agentAccessSummary)
        .addDropdown((dropdown) => {
          for (const zone of ZONE_ORDER) {
            dropdown.addOption(zone, ZONE_METADATA[zone].label);
          }
          dropdown.setValue(rule.zone).onChange((value) => {
            void (async () => {
              this.plugin.settings.folderRules = upsertFolderRule(
                this.plugin.settings.folderRules,
                rule.path,
                value as ZoneType,
                rule.note
              );
              await this.plugin.saveSettingsAndMaybeSync();
              this.display();
            })();
          });
        })
        .addExtraButton((btn) =>
          btn
            .setIcon("trash")
            .setTooltip(`Remove rule for ${rule.path}`)
            .onClick(() => {
              void (async () => {
                this.plugin.settings.folderRules = removeFolderRule(
                  this.plugin.settings.folderRules,
                  rule.path
                );
                await this.plugin.saveSettingsAndMaybeSync();
                this.display();
              })();
            })
        );
    }
  }

  private renderOverridesSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Note overrides and system locks")
      .setHeading();

    new Setting(containerEl)
      .setName("Frontmatter override key")
      .setDesc("YAML property that overrides a single note's zone (Sanctuary, Reference, or Sandbox).")
      .addText((text) =>
        text
          .setPlaceholder("agent_zone")
          .setValue(this.plugin.settings.frontmatterKey)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.frontmatterKey = value.trim();
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          })
      );

    const parseCsv = (raw: string): string[] =>
      raw
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);

    new Setting(containerEl)
      .setName("Sanctuary tags")
      .setDesc("Comma-separated tags that lock a note into the Sanctuary zone.")
      .addText((text) =>
        text
          .setPlaceholder("#private, #personal")
          .setValue(this.plugin.settings.sanctuaryTags.join(", "))
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.sanctuaryTags = parseCsv(value);
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Reference tags")
      .setDesc("Comma-separated tags that mark a note as read-only Reference.")
      .addText((text) =>
        text
          .setPlaceholder("#evergreen, #docs")
          .setValue(this.plugin.settings.referenceTags.join(", "))
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.referenceTags = parseCsv(value);
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Sandbox tags")
      .setDesc("Comma-separated tags that mark a note as AI-editable Sandbox.")
      .addText((text) =>
        text
          .setPlaceholder("#draft, #staging")
          .setValue(this.plugin.settings.sandboxTags.join(", "))
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.sandboxTags = parseCsv(value);
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Protected system paths")
      .setDesc("Comma-separated system directories always locked as Sanctuary.")
      .addText((text) =>
        text
          .setPlaceholder(`${this.app.vault.configDir}, .trash, .git`)
          .setValue(this.plugin.settings.protectedSystemPaths.join(", "))
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.protectedSystemPaths = parseCsv(value);
              await this.plugin.saveSettingsAndMaybeSync();
            })();
          })
      );
  }

  private renderSyncTargetsSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Policy file synchronization")
      .setDesc("Generated sections use AgentFence markers so your custom rules outside them are preserved.")
      .setHeading();

    new Setting(containerEl)
      .setName("Sync AGENTS.md")
      .setDesc("Cross-agent boundary and schema instructions for Codex, Cursor, and MCP tools.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncTargets.agentsMd)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.syncTargets.agentsMd = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Sync CLAUDE.md")
      .setDesc("Vault boundary and schema instructions for Claude Code and Claudian.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncTargets.claudeMd)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.syncTargets.claudeMd = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Sync .cursorignore")
      .setDesc("Exclude Sanctuary and protected system paths from Cursor indexing.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncTargets.cursorIgnore)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.syncTargets.cursorIgnore = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Sync .claudeignore")
      .setDesc("Exclude Sanctuary and protected system paths from Claude scanning.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncTargets.claudeIgnore)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.syncTargets.claudeIgnore = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Sync .claude/settings.json deny rules")
      .setDesc("Merge Read, Edit, and Write permissions.deny rules for Sanctuary and Reference folders.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.syncTargets.claudeSettingsJson)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.syncTargets.claudeSettingsJson = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Include Bases (.base) schema summaries")
      .setDesc("Scan non-Sanctuary .base files and inject expected frontmatter properties into AGENTS.md and CLAUDE.md.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.includeBasesSchemas)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.includeBasesSchemas = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Instruction line budget")
      .setDesc("Soft maximum lines for the managed instruction block to prevent prompt drift (recommended: 100-180).")
      .addSlider((slider) =>
        slider
          .setLimits(60, 200, 10)
          .setValue(this.plugin.settings.maxGeneratedLines)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.maxGeneratedLines = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Custom vault conventions")
      .setDesc("Extra Markdown bullets appended inside the managed block of AGENTS.md and CLAUDE.md.")
      .addTextArea((area) => {
        area.setValue(this.plugin.settings.customGuidelines);
        area.inputEl.rows = 4;
        area.inputEl.addClass("agentfence-textarea");
        area.onChange((value) => {
          void (async () => {
            this.plugin.settings.customGuidelines = value;
            await this.plugin.saveSettings();
          })();
        });
      });

    new Setting(containerEl)
      .setName("Run policy sync")
      .setDesc("Preview generated changes or write all enabled policy files now.")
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
  }

  private renderGuardSection(containerEl: HTMLElement): void {
    new Setting(containerEl)
      .setName("Sanctuary guard")
      .setDesc("Detects external modifications (such as CLI agents or MCP servers) to protected notes and enables one-click restore.")
      .setHeading();

    new Setting(containerEl)
      .setName("Enable Sanctuary guard")
      .setDesc("Monitor protected zones for modifications made outside the Obsidian editor.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.guard.enabled)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.guard.enabled = value;
              await this.plugin.saveSettings();
              if (value) {
                await this.plugin.primeGuardedSnapshots();
              }
            })();
          })
      );

    new Setting(containerEl)
      .setName("Guard Sanctuary zone")
      .setDesc("Raise alerts when external tools edit, create, or delete notes in Sanctuary.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.guard.guardSanctuary)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.guard.guardSanctuary = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Guard Reference zone")
      .setDesc("Raise alerts when external tools modify or delete read-only Reference notes.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.guard.guardReference)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.guard.guardReference = value;
              await this.plugin.saveSettings();
            })();
          })
      );

    new Setting(containerEl)
      .setName("Auto-revert Sanctuary edits")
      .setDesc("Automatically restore Sanctuary files on external edit while keeping the rejected diff in alert history.")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.guard.autoRevertSanctuary)
          .onChange((value) => {
            void (async () => {
              this.plugin.settings.guard.autoRevertSanctuary = value;
              await this.plugin.saveSettings();
            })();
          })
      );
  }
}
