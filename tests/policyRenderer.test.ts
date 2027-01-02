import { describe, expect, it } from "vitest";
import {
  DEFAULT_SETTINGS,
  IGNORE_MARKER_END,
  IGNORE_MARKER_START,
  MARKDOWN_MARKER_END,
  MARKDOWN_MARKER_START,
} from "../src/constants";
import {
  computeClaudeDenyRules,
  mergeManagedBlock,
  renderAllPolicyFiles,
  renderClaudeSettingsJson,
  renderInstructionBlock,
  renderMcpPolicyJson,
} from "../src/core/policyRenderer";
import type { AgentFenceSettings, BaseSchemaSummary } from "../src/types";

function makeSettings(overrides: Partial<AgentFenceSettings> = {}): AgentFenceSettings {
  return {
    ...DEFAULT_SETTINGS,
    protectedSystemPaths: [".obsidian", ".trash", ".git"],
    folderRules: [...DEFAULT_SETTINGS.folderRules],
    syncTargets: { ...DEFAULT_SETTINGS.syncTargets },
    ...overrides,
  };
}

describe("policyRenderer", () => {
  it("merges managed blocks without disturbing user-authored content outside markers", () => {
    const existing = [
      "# My Custom Vault Rules",
      "Always write in Japanese for daily notes.",
      "",
      MARKDOWN_MARKER_START,
      "OLD GENERATED CONTENT",
      MARKDOWN_MARKER_END,
      "",
      "## Footer Notes",
      "Keep this footer intact.",
    ].join("\n");

    const updated = mergeManagedBlock(
      existing,
      "NEW GENERATED CONTENT",
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END
    );

    expect(updated).toContain("Always write in Japanese for daily notes.");
    expect(updated).toContain("NEW GENERATED CONTENT");
    expect(updated).not.toContain("OLD GENERATED CONTENT");
    expect(updated).toContain("Keep this footer intact.");

    // Idempotent on second merge
    const secondPass = mergeManagedBlock(
      updated,
      "NEW GENERATED CONTENT",
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END
    );
    expect(secondPass).toBe(updated);
  });

  it("preserves user entries in .claude/settings.json while replacing stale AgentFence deny rules", () => {
    const settings = makeSettings({
      folderRules: [
        { path: "Private", zone: "sanctuary" },
        { path: "Archive", zone: "reference" },
        { path: "Inbox", zone: "sandbox" },
      ],
      managedClaudeDenyRules: ["Read(./OldSecret/**)", "Write(./OldSecret/**)"],
    });

    const existingJson = JSON.stringify(
      {
        model: "claude-sonnet",
        permissions: {
          allow: ["Bash(git status)"],
          deny: [
            "Bash(rm -rf *)",
            "Read(./OldSecret/**)",
            "Write(./OldSecret/**)",
          ],
        },
      },
      null,
      2
    );

    const rendered = renderClaudeSettingsJson(existingJson, settings);
    const parsed = JSON.parse(rendered.content) as {
      model: string;
      permissions: { allow: string[]; deny: string[] };
    };

    expect(parsed.model).toBe("claude-sonnet");
    expect(parsed.permissions.allow).toEqual(["Bash(git status)"]);
    // User-owned rule preserved
    expect(parsed.permissions.deny).toContain("Bash(rm -rf *)");
    // Old AgentFence rule removed
    expect(parsed.permissions.deny).not.toContain("Read(./OldSecret/**)");
    // Sanctuary blocks Read, Edit, Write
    expect(parsed.permissions.deny).toContain("Read(./Private/**)");
    expect(parsed.permissions.deny).toContain("Write(./Private/**)");
    // Reference blocks Edit and Write, but allows Read
    expect(parsed.permissions.deny).not.toContain("Read(./Archive/**)");
    expect(parsed.permissions.deny).toContain("Edit(./Archive/**)");
    expect(parsed.permissions.deny).toContain("Write(./Archive/**)");
    // Sandbox is not denied
    expect(parsed.permissions.deny).not.toContain("Write(./Inbox/**)");
  });

  it("compresses Bases schema listings to respect the configured line budget", () => {
    const manyBases: BaseSchemaSummary[] = Array.from({ length: 30 }, (_, idx) => ({
      path: `Databases/Base${idx + 1}.base`,
      name: `Base${idx + 1}`,
      filterSummary: `type == "item${idx + 1}"`,
      properties: [
        { name: "status" },
        { name: "priority" },
        { name: "owner" },
        { name: "due" },
        { name: "tags" },
        { name: "extra" },
      ],
      formulas: ["score"],
      views: ["table (All)"],
    }));

    const compactSettings = makeSettings({ maxGeneratedLines: 65 });
    const compactBlock = renderInstructionBlock(compactSettings, manyBases, "agents");
    expect(compactBlock.split("\n").length).toBeLessThanOrEqual(65);
    expect(compactBlock).toContain("Vault Data Schemas (Bases)");
    expect(compactBlock).toContain("(+1)");

    const tightSettings = makeSettings({ maxGeneratedLines: 45 });
    const tightBlock = renderInstructionBlock(tightSettings, manyBases, "agents");
    expect(tightBlock.split("\n").length).toBeLessThanOrEqual(45);
    expect(tightBlock).toContain("more .base files");
  });

  it("renders all enabled policy targets and tracks ignore files correctly", () => {
    const settings = makeSettings({
      folderRules: [
        { path: "Private", zone: "sanctuary" },
        { path: "Inbox", zone: "sandbox" },
      ],
    });

    const { files, nextManagedClaudeDenyRules } = renderAllPolicyFiles({
      settings,
      bases: [],
      existingFiles: {
        ".cursorignore": "node_modules/\n",
      },
    });

    expect(files.map((f) => f.path)).toEqual([
      "AGENTS.md",
      "CLAUDE.md",
      "GEMINI.md",
      ".cursor/rules/agentfence.mdc",
      ".github/copilot-instructions.md",
      ".cursorignore",
      ".claudeignore",
      ".geminiignore",
      ".claude/settings.json",
    ]);

    const geminiMd = files.find((f) => f.path === "GEMINI.md");
    expect(geminiMd?.content).toContain("Gemini Vault Instructions");
    const cursorMdc = files.find((f) => f.path === ".cursor/rules/agentfence.mdc");
    expect(cursorMdc?.content).toContain("alwaysApply: true");
    expect(cursorMdc?.content).toContain("Cursor Agent or Composer");
    expect(cursorMdc?.content).toContain(MARKDOWN_MARKER_START);
    const copilotMd = files.find((f) => f.path === ".github/copilot-instructions.md");
    expect(copilotMd?.content).toContain("GitHub Copilot Vault Instructions");
    expect(copilotMd?.content).toContain("GitHub Copilot or VS Code agents");
    const geminiIgnore = files.find((f) => f.path === ".geminiignore");
    expect(geminiIgnore?.content).toContain("Private/");

    const mcpJson = JSON.parse(renderMcpPolicyJson(settings)) as {
      zones: { denied: string[]; writable: string[] };
    };
    expect(mcpJson.zones.denied).toContain("Private/");
    expect(mcpJson.zones.writable).toContain("Inbox/");

    const cursorIgnore = files.find((f) => f.path === ".cursorignore");
    expect(cursorIgnore?.content).toContain("node_modules/");
    expect(cursorIgnore?.content).toContain(IGNORE_MARKER_START);
    expect(cursorIgnore?.content).toContain("Private/");
    expect(cursorIgnore?.content).toContain(".obsidian/");
    expect(cursorIgnore?.content).not.toContain("Inbox/");
    expect(cursorIgnore?.content).toContain(IGNORE_MARKER_END);

    expect(nextManagedClaudeDenyRules).toEqual(computeClaudeDenyRules(settings));
  });
});
