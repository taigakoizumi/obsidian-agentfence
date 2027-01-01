import type { GuardConfig, ViolationEvent, ZoneResolution } from "../types";
import { computeLineDiff } from "./diffUtils";
import { normalizeVaultPath } from "./zoneResolver";

/**
 * Pure, framework-independent state engine for SanctuaryGuard.
 * Tracks known file snapshots, distinguishes in-app human edits from
 * external agent/CLI edits, and records actionable ViolationEvents.
 */
export class SanctuaryGuardEngine {
  private snapshots = new Map<string, string>();
  private internalEdits = new Map<string, number>();
  private violations: ViolationEvent[] = [];
  private sequence = 0;

  constructor(private getConfig: () => GuardConfig) {}

  public isZoneGuarded(resolution: ZoneResolution): boolean {
    const cfg = this.getConfig();
    if (!cfg.enabled) return false;
    if (resolution.source === "system") return false;
    if (resolution.zone === "sanctuary") return cfg.guardSanctuary;
    if (resolution.zone === "reference") return cfg.guardReference;
    return false;
  }

  public recordSnapshot(rawPath: string, content: string): void {
    const path = normalizeVaultPath(rawPath);
    const maxBytes = this.getConfig().maxSnapshotSizeKb * 1024;
    if (content.length > maxBytes) {
      return;
    }
    this.snapshots.set(path, content);
  }

  public getSnapshot(rawPath: string): string | undefined {
    return this.snapshots.get(normalizeVaultPath(rawPath));
  }

  public removeSnapshot(rawPath: string): void {
    this.snapshots.delete(normalizeVaultPath(rawPath));
  }

  public clearSnapshots(): void {
    this.snapshots.clear();
  }

  public markInternalEdit(rawPath: string, now = Date.now()): void {
    this.internalEdits.set(normalizeVaultPath(rawPath), now);
  }

  public isInternalEdit(rawPath: string, now = Date.now()): boolean {
    const path = normalizeVaultPath(rawPath);
    const ts = this.internalEdits.get(path);
    if (ts === undefined) return false;
    return now - ts <= this.getConfig().internalEditWindowMs;
  }

  public evaluateModification(
    rawPath: string,
    newContent: string,
    resolution: ZoneResolution,
    now = Date.now()
  ): ViolationEvent | null {
    const path = normalizeVaultPath(rawPath);

    if (!this.isZoneGuarded(resolution)) {
      return null;
    }

    const previous = this.snapshots.get(path);

    // Human edit inside Obsidian editor: update baseline snapshot silently
    if (this.isInternalEdit(path, now)) {
      this.recordSnapshot(path, newContent);
      return null;
    }

    // First time seeing this file without a baseline: record snapshot instead of false alarm
    if (previous === undefined) {
      this.recordSnapshot(path, newContent);
      return null;
    }

    const diff = computeLineDiff(previous, newContent);
    if (!diff.hasChanges) {
      return null;
    }

    const event: ViolationEvent = {
      id: this.nextId(now),
      timestamp: new Date(now).toISOString(),
      path,
      zone: resolution.zone,
      kind: "modified",
      status: "open",
      beforeContent: previous,
      afterContent: newContent,
      addedLines: diff.addedLines,
      removedLines: diff.removedLines,
      diffPreview: diff.preview,
    };

    this.pushViolation(event);
    return event;
  }

  public evaluateCreation(
    rawPath: string,
    newContent: string,
    resolution: ZoneResolution,
    now = Date.now()
  ): ViolationEvent | null {
    const path = normalizeVaultPath(rawPath);

    if (!this.isZoneGuarded(resolution)) {
      return null;
    }

    if (this.isInternalEdit(path, now)) {
      this.recordSnapshot(path, newContent);
      return null;
    }

    const diff = computeLineDiff("", newContent);
    const event: ViolationEvent = {
      id: this.nextId(now),
      timestamp: new Date(now).toISOString(),
      path,
      zone: resolution.zone,
      kind: "created",
      status: "open",
      beforeContent: null,
      afterContent: newContent,
      addedLines: diff.addedLines,
      removedLines: 0,
      diffPreview: diff.preview,
    };

    this.pushViolation(event);
    return event;
  }

  public evaluateDeletion(
    rawPath: string,
    resolution: ZoneResolution,
    now = Date.now()
  ): ViolationEvent | null {
    const path = normalizeVaultPath(rawPath);

    if (!this.isZoneGuarded(resolution)) {
      this.removeSnapshot(path);
      return null;
    }

    const previous = this.snapshots.get(path) ?? null;

    if (this.isInternalEdit(path, now)) {
      this.removeSnapshot(path);
      return null;
    }

    const diff = previous !== null ? computeLineDiff(previous, "") : null;
    const event: ViolationEvent = {
      id: this.nextId(now),
      timestamp: new Date(now).toISOString(),
      path,
      zone: resolution.zone,
      kind: "deleted",
      status: "open",
      beforeContent: previous,
      afterContent: null,
      addedLines: 0,
      removedLines: diff?.removedLines ?? 0,
      diffPreview: diff?.preview ?? [],
    };

    this.pushViolation(event);
    return event;
  }

  public getViolations(): ViolationEvent[] {
    return [...this.violations];
  }

  public getOpenViolations(): ViolationEvent[] {
    return this.violations.filter((v) => v.status === "open");
  }

  public markViolationStatus(
    id: string,
    status: ViolationEvent["status"]
  ): ViolationEvent | null {
    const target = this.violations.find((v) => v.id === id);
    if (!target) return null;
    target.status = status;

    if (status === "accepted") {
      if (target.afterContent !== null) {
        this.recordSnapshot(target.path, target.afterContent);
      } else {
        this.removeSnapshot(target.path);
      }
    } else if (status === "reverted" || status === "auto-reverted") {
      if (target.beforeContent !== null) {
        this.recordSnapshot(target.path, target.beforeContent);
      } else {
        this.removeSnapshot(target.path);
      }
    }

    return target;
  }

  public clearResolvedViolations(): void {
    this.violations = this.violations.filter((v) => v.status === "open");
  }

  private pushViolation(event: ViolationEvent): void {
    this.violations.unshift(event);
    const maxHistory = Math.max(5, this.getConfig().maxViolationHistory);
    if (this.violations.length > maxHistory) {
      this.violations = this.violations.slice(0, maxHistory);
    }
  }

  private nextId(now: number): string {
    this.sequence += 1;
    return `af-${now}-${this.sequence}`;
  }
}
