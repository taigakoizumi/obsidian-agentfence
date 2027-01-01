import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/constants";
import { SanctuaryGuardEngine } from "../src/core/sanctuaryGuard";
import type { GuardConfig, ZoneResolution } from "../src/types";

function makeEngine(overrides: Partial<GuardConfig> = {}): SanctuaryGuardEngine {
  const cfg: GuardConfig = {
    ...DEFAULT_SETTINGS.guard,
    ...overrides,
  };
  return new SanctuaryGuardEngine(() => cfg);
}

const SANCTUARY_RES: ZoneResolution = {
  zone: "sanctuary",
  source: "folder",
  matchedPattern: "Private",
};

const REFERENCE_RES: ZoneResolution = {
  zone: "reference",
  source: "folder",
  matchedPattern: "Archive",
};

const SANDBOX_RES: ZoneResolution = {
  zone: "sandbox",
  source: "folder",
  matchedPattern: "Inbox",
};

describe("SanctuaryGuardEngine", () => {
  it("silently updates snapshot on trusted in-app edits", () => {
    const engine = makeEngine({ internalEditWindowMs: 3000 });
    engine.recordSnapshot("Private/Diary.md", "Line 1\n");
    engine.markInternalEdit("Private/Diary.md", 1000);

    const violation = engine.evaluateModification(
      "Private/Diary.md",
      "Line 1\nLine 2\n",
      SANCTUARY_RES,
      2000
    );

    expect(violation).toBeNull();
    expect(engine.getSnapshot("Private/Diary.md")).toBe("Line 1\nLine 2\n");
    expect(engine.getViolations()).toHaveLength(0);
  });

  it("raises a violation with line diff on external Sanctuary modification", () => {
    const engine = makeEngine({ internalEditWindowMs: 3000 });
    engine.recordSnapshot("Private/Diary.md", "Keep this secret.\nLine 2");

    const violation = engine.evaluateModification(
      "Private/Diary.md",
      "Keep this secret.\nAI rewrote this line",
      SANCTUARY_RES,
      10000
    );

    expect(violation).not.toBeNull();
    expect(violation?.kind).toBe("modified");
    expect(violation?.zone).toBe("sanctuary");
    expect(violation?.addedLines).toBe(1);
    expect(violation?.removedLines).toBe(1);
    expect(violation?.beforeContent).toBe("Keep this secret.\nLine 2");
    expect(engine.getOpenViolations()).toHaveLength(1);
  });

  it("ignores modifications with no actual content change", () => {
    const engine = makeEngine();
    engine.recordSnapshot("Archive/Doc.md", "Stable content");

    const violation = engine.evaluateModification(
      "Archive/Doc.md",
      "Stable content",
      REFERENCE_RES,
      5000
    );

    expect(violation).toBeNull();
  });

  it("never flags Sandbox files", () => {
    const engine = makeEngine();
    engine.recordSnapshot("Inbox/Draft.md", "Initial");

    const violation = engine.evaluateModification(
      "Inbox/Draft.md",
      "Agent expanded draft",
      SANDBOX_RES,
      5000
    );

    expect(violation).toBeNull();
  });

  it("records external deletions with previous snapshot for recovery", () => {
    const engine = makeEngine();
    engine.recordSnapshot("Private/Important.md", "Do not delete me");

    const violation = engine.evaluateDeletion(
      "Private/Important.md",
      SANCTUARY_RES,
      8000
    );

    expect(violation).not.toBeNull();
    expect(violation?.kind).toBe("deleted");
    expect(violation?.beforeContent).toBe("Do not delete me");

    // Restoring marks status reverted and keeps snapshot intact
    engine.markViolationStatus(violation!.id, "reverted");
    expect(engine.getOpenViolations()).toHaveLength(0);
    expect(engine.getSnapshot("Private/Important.md")).toBe("Do not delete me");
  });

  it("detects unexpected external file creations in protected zones", () => {
    const engine = makeEngine();
    const violation = engine.evaluateCreation(
      "Private/AgentNote.md",
      "# Generated summary",
      SANCTUARY_RES,
      9000
    );

    expect(violation).not.toBeNull();
    expect(violation?.kind).toBe("created");
    expect(violation?.addedLines).toBe(1);

    // Accepting updates baseline snapshot
    engine.markViolationStatus(violation!.id, "accepted");
    expect(engine.getSnapshot("Private/AgentNote.md")).toBe("# Generated summary");
  });
});
