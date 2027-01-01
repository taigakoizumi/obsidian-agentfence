import { App, Modal, Notice } from "obsidian";
import type { RenderedPolicyFile } from "../types";

export class SyncPreviewModal extends Modal {
  private selectedIndex = 0;

  constructor(
    app: App,
    private files: RenderedPolicyFile[],
    private onConfirmSync: () => Promise<void>
  ) {
    super(app);
  }

  public onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("agentfence-modal");

    this.setTitle("Policy sync preview");

    if (this.files.length === 0) {
      contentEl.createEl("p", {
        text: "No sync targets are currently enabled. Enable targets in AgentFence settings.",
        cls: "agentfence-muted",
      });
      return;
    }

    const changedCount = this.files.filter((f) => f.changed || !f.exists).length;
    const summaryEl = contentEl.createDiv({ cls: "agentfence-preview-summary" });
    summaryEl.setText(
      changedCount > 0
        ? `${changedCount} of ${this.files.length} target file(s) will be created or updated. Existing user text outside AgentFence markers is preserved.`
        : "All enabled target files are already up to date."
    );

    const tabsEl = contentEl.createDiv({ cls: "agentfence-tabs" });
    const bodyEl = contentEl.createDiv({ cls: "agentfence-preview-body" });

    const renderSelected = () => {
      tabsEl.empty();
      bodyEl.empty();

      this.files.forEach((file, index) => {
        const tabBtn = tabsEl.createEl("button", {
          cls: `agentfence-tab ${index === this.selectedIndex ? "is-active" : ""}`,
        });
        tabBtn.createSpan({ text: file.path });

        const statusLabel = !file.exists
          ? "New"
          : file.changed
          ? "Update"
          : "Synced";
        const statusCls = !file.exists
          ? "is-new"
          : file.changed
          ? "is-changed"
          : "is-synced";

        tabBtn.createSpan({
          text: statusLabel,
          cls: `agentfence-pill ${statusCls}`,
        });

        tabBtn.addEventListener("click", () => {
          this.selectedIndex = index;
          renderSelected();
        });
      });

      const current = this.files[this.selectedIndex];
      if (!current) return;

      const metaBar = bodyEl.createDiv({ cls: "agentfence-preview-meta" });
      metaBar.createSpan({ text: current.purpose, cls: "agentfence-muted" });
      metaBar.createSpan({
        text: `${current.lineCount} lines`,
        cls: "agentfence-pill",
      });

      const pre = bodyEl.createEl("pre", { cls: "agentfence-code-block" });
      pre.createEl("code", { text: current.content });
    };

    renderSelected();

    const footerEl = contentEl.createDiv({ cls: "agentfence-modal-footer" });
    const cancelBtn = footerEl.createEl("button", { text: "Close" });
    cancelBtn.addEventListener("click", () => this.close());

    const syncBtn = footerEl.createEl("button", {
      text: changedCount > 0 ? `Sync ${changedCount} file(s)` : "Re-sync anyway",
      cls: "mod-cta",
    });
    syncBtn.addEventListener("click", () => {
      void (async () => {
        syncBtn.disabled = true;
        try {
          await this.onConfirmSync();
          this.close();
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          new Notice(`AgentFence sync failed: ${message}`);
          syncBtn.disabled = false;
        }
      })();
    });
  }

  public onClose(): void {
    this.contentEl.empty();
  }
}
