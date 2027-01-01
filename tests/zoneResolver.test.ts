import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../src/constants";
import {
  normalizeVaultPath,
  pathMatchesPrefix,
  removeFolderRule,
  resolveZone,
  upsertFolderRule,
} from "../src/core/zoneResolver";
import type { AgentFenceSettings } from "../src/types";

function makeSettings(overrides: Partial<AgentFenceSettings> = {}): AgentFenceSettings {
  return {
    ...DEFAULT_SETTINGS,
    protectedSystemPaths: [".obsidian", ".trash", ".git"],
    folderRules: [...DEFAULT_SETTINGS.folderRules],
    ...overrides,
  };
}

describe("zoneResolver", () => {
  it("normalizes vault paths cleanly", () => {
    expect(normalizeVaultPath("/Private//Journal/")).toBe("Private/Journal");
    expect(normalizeVaultPath("Private\\Daily\\2027.md")).toBe("Private/Daily/2027.md");
    expect(normalizeVaultPath("./Inbox/draft.md")).toBe("Inbox/draft.md");
    expect(normalizeVaultPath("/")).toBe("");
  });

  it("matches folder prefixes on strict path segment boundaries", () => {
    expect(pathMatchesPrefix("Private/2027-01-01.md", "Private")).toBe(true);
    expect(pathMatchesPrefix("Private", "Private")).toBe(true);
    expect(pathMatchesPrefix("PrivateNotes/2027-01-01.md", "Private")).toBe(false);
  });

  it("always locks protected system paths as Sanctuary regardless of metadata", () => {
    const settings = makeSettings({ defaultZone: "sandbox" });
    const res = resolveZone(".obsidian/plugins/agentfence/data.json", settings, {
      frontmatter: { agent_zone: "sandbox" },
      tags: ["#agent/sandbox"],
    });
    expect(res.zone).toBe("sanctuary");
    expect(res.source).toBe("system");
  });

  it("prefers deepest nested folder rule over parent folder rule", () => {
    const settings = makeSettings({
      folderRules: [
        { path: "Projects", zone: "reference" },
        { path: "Projects/Drafts", zone: "sandbox" },
        { path: "Projects/Drafts/Confidential", zone: "sanctuary" },
      ],
    });

    expect(resolveZone("Projects/Spec.md", settings).zone).toBe("reference");
    expect(resolveZone("Projects/Drafts/Idea.md", settings).zone).toBe("sandbox");
    expect(resolveZone("Projects/Drafts/Confidential/Salary.md", settings).zone).toBe(
      "sanctuary"
    );
  });

  it("applies frontmatter override above tags and folder rules", () => {
    const settings = makeSettings();
    const res = resolveZone("Private/Shareable.md", settings, {
      frontmatter: { agent_zone: "sandbox" },
      tags: ["#private"],
    });
    expect(res.zone).toBe("sandbox");
    expect(res.source).toBe("frontmatter");
  });

  it("applies strictest matching tag including nested tag hierarchies", () => {
    const settings = makeSettings();
    const res = resolveZone("Inbox/Note.md", settings, {
      tags: ["#agent/sandbox", "#agent/sanctuary/diary"],
    });
    expect(res.zone).toBe("sanctuary");
    expect(res.source).toBe("tag");
    expect(res.matchedPattern).toBe("#agent/sanctuary");
  });

  it("falls back to default zone when nothing matches", () => {
    const settings = makeSettings({ defaultZone: "reference" });
    const res = resolveZone("Knowledge/GraphTheory.md", settings);
    expect(res.zone).toBe("reference");
    expect(res.source).toBe("default");
  });

  it("upserts and removes folder rules cleanly", () => {
    let rules = upsertFolderRule([], "Inbox/", "sandbox", "Draft area");
    rules = upsertFolderRule(rules, "Private", "sanctuary", "Journal");
    expect(rules.map((r) => r.path)).toEqual(["Private", "Inbox"]);

    rules = upsertFolderRule(rules, "Inbox", "reference", "Frozen inbox");
    expect(rules.find((r) => r.path === "Inbox")?.zone).toBe("reference");

    rules = removeFolderRule(rules, "Private");
    expect(rules.map((r) => r.path)).toEqual(["Inbox"]);
  });
});
