import { App, Modal, Notice } from "obsidian";
import { ZONE_METADATA } from "../constants";
import type { ViolationEvent } from "../types";

export interface ViolationModalActions {
  onRestore: (event: ViolationEvent) => Promise<void>;
  onAccept: (event: ViolationEvent) => Promise<void>;
  onOpenNote: (path: string) => Promise<void>;
}

export class ViolationModal extends Modal {
  constructor(
    app: App,
    private violation: ViolationEvent,
    private actions: ViolationModalActions
  ) {
    super(app);
  }

  public onOpen(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.addClass("agentfence-modal");

    const zoneMeta = ZONE_METADATA[this.violation.zone];
    this.setTitle(`Guard alert: ${zoneMeta.label} zone`);

    const headerEl = contentEl.createDiv({ cls: "agentfence-violation-header" });
    headerEl.createDiv({
      text: this.violation.path,
      cls: "agentfence-violation-path",
    });

    const badgesEl = headerEl.createDiv({ cls: "agentfence-badges-row" });
    badgesEl.createSpan({
      text: zoneMeta.label,
      cls: `agentfence-pill agentfence-zone-${this.violation.zone}`,
    });
    badgesEl.createSpan({
      text: `Event: ${this.violation.kind}`,
      cls: "agentfence-pill",
    });
    badgesEl.createSpan({
      text: `+${this.violation.addedLines} / -${this.violation.removedLines} lines`,
      cls: "agentfence-pill",
    });
    badgesEl.createSpan({
      text: `Status: ${this.violation.status}`,
      cls: "agentfence-pill",
    });

    const timeEl = contentEl.createEl("p", {
      text: `Detected at ${new Date(this.violation.timestamp).toLocaleString()}`,
      cls: "agentfence-muted",
    });
    timeEl.addClass("agentfence-compact-note");

    const diffBox = contentEl.createDiv({ cls: "agentfence-diff-box" });
    if (this.violation.diffPreview.length === 0) {
      diffBox.createEl("p", {
        text: "No text diff available (file had no cached snapshot or was empty).",
        cls: "agentfence-muted",
      });
    } else {
      for (const line of this.violation.diffPreview) {
        const prefix =
          line.type === "added" ? "+" : line.type === "removed" ? "-" : " ";
        const row = diffBox.createDiv({
          cls: `agentfence-diff-line is-${line.type}`,
        });
        row.createSpan({ text: prefix, cls: "agentfence-diff-prefix" });
        row.createSpan({ text: line.text, cls: "agentfence-diff-text" });
      }
    }

    const footerEl = contentEl.createDiv({ cls: "agentfence-modal-footer" });

    const openBtn = footerEl.createEl("button", { text: "Open note" });
    openBtn.addEventListener("click", () => {
      void (async () => {
        await this.actions.onOpenNote(this.violation.path);
        this.close();
      })();
    });

    if (this.violation.status === "open") {
      const acceptBtn = footerEl.createEl("button", { text: "Accept change" });
      acceptBtn.addEventListener("click", () => {
        void (async () => {
          acceptBtn.disabled = true;
          await this.actions.onAccept(this.violation);
          new Notice(`Accepted external edit on ${this.violation.path}.`);
          this.close();
        })();
      });

      const canRestore =
        (this.violation.kind === "modified" && this.violation.beforeContent !== null) ||
        (this.violation.kind === "deleted" && this.violation.beforeContent !== null) ||
        this.violation.kind === "created";

      if (canRestore) {
        const restoreLabel =
          this.violation.kind === "created"
            ? "Trash created file"
            : "Restore snapshot";
        const restoreBtn = footerEl.createEl("button", {
          text: restoreLabel,
          cls: "mod-warning",
        });
        restoreBtn.addEventListener("click", () => {
          void (async () => {
            restoreBtn.disabled = true;
            try {
              await this.actions.onRestore(this.violation);
              new Notice(`Restored ${this.violation.path}.`);
              this.close();
            } catch (err) {
              const message = err instanceof Error ? err.message : String(err);
              new Notice(`Failed to restore: ${message}`);
              restoreBtn.disabled = false;
            }
          })();
        });
      }
    }

    const closeBtn = footerEl.createEl("button", { text: "Close" });
    closeBtn.addEventListener("click", () => this.close());
  }

  public onClose(): void {
    this.contentEl.empty();
  }
}
