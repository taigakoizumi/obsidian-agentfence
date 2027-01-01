import type { App } from "obsidian";
import { ZONE_METADATA } from "../constants";
import { getDirectFolderRule, normalizeVaultPath } from "../core/zoneResolver";
import type { AgentFenceSettings, ZoneType } from "../types";

const BADGE_CLASS = "agentfence-explorer-badge";

/**
 * Decorates folders in Obsidian's File Explorer with subtle zone badges
 * for explicitly configured folder rules and protected system folders.
 */
export class ExplorerDecorator {
  private observer: MutationObserver | null = null;
  private rafId: number | null = null;

  constructor(
    private app: App,
    private getSettings: () => AgentFenceSettings
  ) {}

  public start(): void {
    this.refresh();
    this.attachObserver();
  }

  public refresh(): void {
    const settings = this.getSettings();
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");

    for (const leaf of leaves) {
      const container = leaf.view.containerEl;
      if (!settings.showExplorerBadges) {
        this.clearBadges(container);
        continue;
      }

      const folderTitleEls = container.querySelectorAll<HTMLElement>(
        ".nav-folder-title[data-path]"
      );

      folderTitleEls.forEach((titleEl) => {
        const rawPath = titleEl.getAttribute("data-path");
        if (!rawPath) return;

        const cleanPath = normalizeVaultPath(rawPath);
        const directRule = getDirectFolderRule(settings.folderRules, cleanPath);
        const isSystem = settings.protectedSystemPaths.some(
          (sys) => normalizeVaultPath(sys) === cleanPath
        );

        const targetZone: ZoneType | null = isSystem
          ? "sanctuary"
          : directRule?.zone ?? null;

        this.applyBadge(titleEl, targetZone);
      });
    }
  }

  public destroy(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    for (const leaf of leaves) {
      this.clearBadges(leaf.view.containerEl);
    }
  }

  private attachObserver(): void {
    if (this.observer) {
      this.observer.disconnect();
    }

    const leaves = this.app.workspace.getLeavesOfType("file-explorer");
    if (leaves.length === 0) return;

    this.observer = new MutationObserver(() => {
      this.scheduleRefresh();
    });

    for (const leaf of leaves) {
      this.observer.observe(leaf.view.containerEl, {
        childList: true,
        subtree: true,
      });
    }
  }

  private scheduleRefresh(): void {
    if (this.rafId !== null) return;
    this.rafId = window.requestAnimationFrame(() => {
      this.rafId = null;
      this.refresh();
    });
  }

  private applyBadge(titleEl: HTMLElement, zone: ZoneType | null): void {
    const existing = titleEl.querySelector<HTMLElement>(`:scope > .${BADGE_CLASS}`);

    if (!zone) {
      existing?.remove();
      return;
    }

    const meta = ZONE_METADATA[zone];
    if (existing) {
      if (existing.dataset.zone === zone) {
        return;
      }
      existing.remove();
    }

    const badge = titleEl.createSpan({
      cls: `${BADGE_CLASS} agentfence-zone-${zone}`,
      text: meta.badgeText,
    });
    badge.dataset.zone = zone;
    badge.setAttribute("aria-label", `AgentFence zone: ${meta.label}`);
    badge.setAttribute("title", `AgentFence: ${meta.label} — ${meta.agentAccessSummary}`);
  }

  private clearBadges(root: HTMLElement): void {
    root.querySelectorAll(`.${BADGE_CLASS}`).forEach((el) => el.remove());
  }
}
