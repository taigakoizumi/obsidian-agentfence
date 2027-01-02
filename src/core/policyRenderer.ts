import {
  CURSOR_MDC_DEFAULT_HEADER,
  IGNORE_MARKER_END,
  IGNORE_MARKER_START,
  MARKDOWN_MARKER_END,
  MARKDOWN_MARKER_START,
  ZONE_METADATA,
} from "../constants";
import type {
  AgentFenceSettings,
  BaseSchemaSummary,
  FolderZoneRule,
  RenderedPolicyFile,
} from "../types";
import { normalizeTag, normalizeVaultPath, sortFolderRules } from "./zoneResolver";

export interface PolicyRenderInput {
  settings: AgentFenceSettings;
  bases: BaseSchemaSummary[];
  existingFiles: Record<string, string | null>;
}

/**
 * Merges a managed block into existing file content without disturbing
 * user-authored text outside the start/end markers.
 */
export function mergeManagedBlock(
  existingContent: string | null,
  managedBody: string,
  startMarker: string,
  endMarker: string,
  defaultHeader?: string
): string {
  const block = `${startMarker}\n${managedBody.trimEnd()}\n${endMarker}`;

  if (existingContent === null || existingContent.trim().length === 0) {
    if (defaultHeader) {
      return `${defaultHeader.trimEnd()}\n\n${block}\n`;
    }
    return `${block}\n`;
  }

  const startIdx = existingContent.indexOf(startMarker);
  const endIdx = existingContent.indexOf(endMarker);

  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    const before = existingContent.slice(0, startIdx);
    const after = existingContent.slice(endIdx + endMarker.length);
    return `${before}${block}${after}`;
  }

  const trimmedExisting = existingContent.trimEnd();
  return `${trimmedExisting}\n\n${block}\n`;
}

function formatFolderTableRows(rules: FolderZoneRule[]): string[] {
  const sorted = sortFolderRules(rules);
  if (sorted.length === 0) {
    return ["| _(No explicit folder overrides)_ | — | — |"];
  }
  return sorted.map((rule) => {
    const cleanPath = normalizeVaultPath(rule.path);
    const meta = ZONE_METADATA[rule.zone];
    const note = rule.note?.trim() ? rule.note.trim().replace(/\|/g, "\\|") : meta.agentAccessSummary;
    return `| \`${cleanPath}/\` | **${meta.label}** | ${note} |`;
  });
}

function renderBasesSection(
  bases: BaseSchemaSummary[],
  compact: boolean,
  maxBases: number
): string[] {
  if (bases.length === 0) {
    return [];
  }

  const lines: string[] = [
    "### Vault Data Schemas (Bases)",
    "Preserve these frontmatter properties when creating or editing notes in Sandbox folders:",
    "",
  ];

  const visible = bases.slice(0, maxBases);
  for (const base of visible) {
    const props = base.properties.map((p) => `\`${p.name}\``);
    const propsList = compact
      ? props.slice(0, 5).join(", ") + (props.length > 5 ? ` (+${props.length - 5})` : "")
      : props.join(", ");

    if (compact) {
      const filterPart = base.filterSummary ? ` | filter: \`${base.filterSummary}\`` : "";
      const propPart = propsList ? ` | props: ${propsList}` : "";
      lines.push(`- **${base.name}** (\`${base.path}\`)${filterPart}${propPart}`);
    } else {
      lines.push(`- **${base.name}** (\`${base.path}\`)`);
      if (base.filterSummary) {
        lines.push(`  - Filter: \`${base.filterSummary}\``);
      }
      if (propsList) {
        lines.push(`  - Properties: ${propsList}`);
      }
      if (base.formulas.length > 0) {
        lines.push(`  - Formulas: ${base.formulas.map((f) => `\`${f}\``).join(", ")}`);
      }
    }
  }

  if (bases.length > visible.length) {
    lines.push(`- _...and ${bases.length - visible.length} more .base files in this vault._`);
  }

  return lines;
}

/**
 * Generates the Markdown instruction block shared by AGENTS.md and CLAUDE.md.
 * Automatically compresses Bases schema details to stay within `maxGeneratedLines`.
 */
export function renderInstructionBlock(
  settings: AgentFenceSettings,
  bases: BaseSchemaSummary[],
  targetVariant: "agents" | "claude" | "gemini" | "cursor" | "copilot"
): string {
  const buildBlock = (compactBases: boolean, maxBases: number): string => {
    const lines: string[] = [];

    lines.push("## AgentFence Vault Boundaries");
    lines.push(
      targetVariant === "claude"
        ? "_Managed by AgentFence for Obsidian. Follow these boundaries strictly when using Claude Code or MCP tools._"
        : targetVariant === "gemini"
        ? "_Managed by AgentFence for Obsidian. Follow these boundaries strictly when using Gemini agents or MCP tools._"
        : targetVariant === "cursor"
        ? "_Managed by AgentFence for Obsidian. Follow these boundaries strictly when using Cursor Agent or Composer._"
        : targetVariant === "copilot"
        ? "_Managed by AgentFence for Obsidian. Follow these boundaries strictly when using GitHub Copilot or VS Code agents._"
        : "_Managed by AgentFence for Obsidian. Follow these boundaries strictly when reading or editing this vault._"
    );
    lines.push("");

    const defaultMeta = ZONE_METADATA[settings.defaultZone];
    lines.push(`- **Default zone for unlisted folders:** **${defaultMeta.label}** — ${defaultMeta.agentAccessSummary}`);
    lines.push(
      `- **System-locked paths (strictly forbidden):** ${settings.protectedSystemPaths
        .map((p) => `\`${normalizeVaultPath(p)}/\``)
        .join(", ")}`
    );

    if (settings.frontmatterKey.trim()) {
      lines.push(
        `- **Per-note frontmatter override:** \`${settings.frontmatterKey.trim()}: sanctuary | reference | sandbox\``
      );
    }

    const tagParts: string[] = [];
    if (settings.sanctuaryTags.length > 0) {
      tagParts.push(`Sanctuary: ${settings.sanctuaryTags.map((t) => `\`#${normalizeTag(t)}\``).join(", ")}`);
    }
    if (settings.referenceTags.length > 0) {
      tagParts.push(`Reference: ${settings.referenceTags.map((t) => `\`#${normalizeTag(t)}\``).join(", ")}`);
    }
    if (settings.sandboxTags.length > 0) {
      tagParts.push(`Sandbox: ${settings.sandboxTags.map((t) => `\`#${normalizeTag(t)}\``).join(", ")}`);
    }
    if (tagParts.length > 0) {
      lines.push(`- **Tag overrides:** ${tagParts.join(" · ")}`);
    }

    lines.push("");
    lines.push("### Zone Definitions");
    lines.push(`- **Sanctuary**: ${ZONE_METADATA.sanctuary.agentAccessSummary}`);
    lines.push(`- **Reference**: ${ZONE_METADATA.reference.agentAccessSummary}`);
    lines.push(`- **Sandbox**: ${ZONE_METADATA.sandbox.agentAccessSummary}`);

    lines.push("");
    lines.push("### Folder Permissions");
    lines.push("| Folder | Zone | Rule |");
    lines.push("| :--- | :--- | :--- |");
    lines.push(...formatFolderTableRows(settings.folderRules));

    if (settings.includeBasesSchemas && bases.length > 0) {
      lines.push("");
      lines.push(...renderBasesSection(bases, compactBases, maxBases));
    }

    const trimmedGuidelines = settings.customGuidelines.trim();
    if (trimmedGuidelines.length > 0) {
      lines.push("");
      lines.push("### Vault Conventions");
      lines.push(trimmedGuidelines);
    }

    return lines.join("\n");
  };

  const budget = Math.max(40, settings.maxGeneratedLines);

  // Attempt 1: full detail
  const full = buildBlock(false, bases.length);
  if (full.split("\n").length <= budget) {
    return full;
  }

  // Attempt 2: compact single-line Base entries
  const compact = buildBlock(true, bases.length);
  if (compact.split("\n").length <= budget) {
    return compact;
  }

  // Attempt 3: cap the number of listed Bases to fit comfortably under the budget
  const excess = compact.split("\n").length - budget;
  const maxAllowedBases = Math.max(3, bases.length - excess - 1);
  return buildBlock(true, maxAllowedBases);
}

/**
 * Generates ignore patterns for `.cursorignore` and `.claudeignore`.
 * Includes protected system paths and all Sanctuary folders.
 */
export function renderIgnoreBlock(settings: AgentFenceSettings): string {
  const entries = new Set<string>();

  for (const sysPath of settings.protectedSystemPaths) {
    const clean = normalizeVaultPath(sysPath);
    if (clean) {
      entries.add(`${clean}/`);
    }
  }

  for (const rule of sortFolderRules(settings.folderRules)) {
    if (rule.zone === "sanctuary") {
      const clean = normalizeVaultPath(rule.path);
      if (clean) {
        entries.add(`${clean}/`);
      }
    }
  }

  const lines = Array.from(entries).sort((a, b) => a.localeCompare(b));
  if (lines.length === 0) {
    return "# No Sanctuary folders configured";
  }
  return lines.join("\n");
}

/**
 * Computes the list of Claude Code `permissions.deny` rules that AgentFence manages.
 * - Sanctuary & system paths: deny Read, Edit, Write
 * - Reference folders: deny Edit, Write (read remains allowed)
 */
export function computeClaudeDenyRules(settings: AgentFenceSettings): string[] {
  const rules = new Set<string>();

  const addFullLock = (rawPath: string) => {
    const clean = normalizeVaultPath(rawPath);
    if (!clean) return;
    rules.add(`Read(./${clean}/**)`);
    rules.add(`Edit(./${clean}/**)`);
    rules.add(`Write(./${clean}/**)`);
  };

  const addWriteLock = (rawPath: string) => {
    const clean = normalizeVaultPath(rawPath);
    if (!clean) return;
    rules.add(`Edit(./${clean}/**)`);
    rules.add(`Write(./${clean}/**)`);
  };

  for (const sysPath of settings.protectedSystemPaths) {
    addFullLock(sysPath);
  }

  for (const folderRule of sortFolderRules(settings.folderRules)) {
    if (folderRule.zone === "sanctuary") {
      addFullLock(folderRule.path);
    } else if (folderRule.zone === "reference") {
      addWriteLock(folderRule.path);
    }
  }

  return Array.from(rules).sort((a, b) => a.localeCompare(b));
}

/**
 * Merges AgentFence-managed deny rules into `.claude/settings.json` while
 * preserving all existing user settings and user-defined permission rules.
 */
export function renderClaudeSettingsJson(
  existingContent: string | null,
  settings: AgentFenceSettings
): { content: string; managedDenyRules: string[] } {
  let parsed: Record<string, unknown> = {};

  if (existingContent && existingContent.trim().length > 0) {
    try {
      const candidate: unknown = JSON.parse(existingContent);
      if (typeof candidate === "object" && candidate !== null && !Array.isArray(candidate)) {
        parsed = { ...(candidate as Record<string, unknown>) };
      }
    } catch {
      // If existing JSON is malformed, start with a clean object rather than crashing
      parsed = {};
    }
  }

  const rawPermissions = parsed.permissions;
  const permissions: Record<string, unknown> =
    typeof rawPermissions === "object" && rawPermissions !== null && !Array.isArray(rawPermissions)
      ? { ...(rawPermissions as Record<string, unknown>) }
      : {};

  const existingDeny = Array.isArray(permissions.deny)
    ? permissions.deny.filter((entry): entry is string => typeof entry === "string")
    : [];

  const previouslyManaged = new Set(settings.managedClaudeDenyRules);
  const userOwnedDeny = existingDeny.filter((entry) => !previouslyManaged.has(entry));

  const nextManaged = computeClaudeDenyRules(settings);
  const mergedDeny = Array.from(new Set([...userOwnedDeny, ...nextManaged]));

  permissions.deny = mergedDeny;
  parsed.permissions = permissions;

  return {
    content: `${JSON.stringify(parsed, null, 2)}\n`,
    managedDenyRules: nextManaged,
  };
}

/**
 * Renders all enabled policy files ready for preview or writing to disk.
 */
export function renderAllPolicyFiles(input: PolicyRenderInput): {
  files: RenderedPolicyFile[];
  nextManagedClaudeDenyRules: string[];
} {
  const { settings, bases, existingFiles } = input;
  const files: RenderedPolicyFile[] = [];
  let nextManagedClaudeDenyRules = [...settings.managedClaudeDenyRules];

  const pushFile = (path: string, content: string, purpose: string) => {
    const existing = existingFiles[path] ?? null;
    files.push({
      path,
      content,
      exists: existing !== null,
      changed: existing !== content,
      lineCount: content.split("\n").length,
      purpose,
    });
  };

  if (settings.syncTargets.agentsMd) {
    const existing = existingFiles["AGENTS.md"] ?? null;
    const block = renderInstructionBlock(settings, bases, "agents");
    const merged = mergeManagedBlock(
      existing,
      block,
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END,
      "# Vault Agent Instructions"
    );
    pushFile("AGENTS.md", merged, "Cross-agent boundary & schema instructions (Codex, Cursor, MCP)");
  }

  if (settings.syncTargets.claudeMd) {
    const existing = existingFiles["CLAUDE.md"] ?? null;
    const block = renderInstructionBlock(settings, bases, "claude");
    const merged = mergeManagedBlock(
      existing,
      block,
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END,
      "# Claude Vault Instructions"
    );
    pushFile("CLAUDE.md", merged, "Claude Code & Claudian vault instructions");
  }

  if (settings.syncTargets.geminiMd) {
    const existing = existingFiles["GEMINI.md"] ?? null;
    const block = renderInstructionBlock(settings, bases, "gemini");
    const merged = mergeManagedBlock(
      existing,
      block,
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END,
      "# Gemini Vault Instructions"
    );
    pushFile("GEMINI.md", merged, "Gemini CLI & agent vault instructions");
  }

  if (settings.syncTargets.cursorRulesMdc) {
    const existing = existingFiles[".cursor/rules/agentfence.mdc"] ?? null;
    const block = renderInstructionBlock(settings, bases, "cursor");
    const merged = mergeManagedBlock(
      existing,
      block,
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END,
      CURSOR_MDC_DEFAULT_HEADER
    );
    pushFile(
      ".cursor/rules/agentfence.mdc",
      merged,
      "Cursor always-apply MDC boundary & Bases schema rules"
    );
  }

  if (settings.syncTargets.copilotInstructionsMd) {
    const existing = existingFiles[".github/copilot-instructions.md"] ?? null;
    const block = renderInstructionBlock(settings, bases, "copilot");
    const merged = mergeManagedBlock(
      existing,
      block,
      MARKDOWN_MARKER_START,
      MARKDOWN_MARKER_END,
      "# GitHub Copilot Vault Instructions"
    );
    pushFile(
      ".github/copilot-instructions.md",
      merged,
      "GitHub Copilot & VS Code agent vault instructions"
    );
  }

  if (settings.syncTargets.cursorIgnore) {
    const existing = existingFiles[".cursorignore"] ?? null;
    const block = renderIgnoreBlock(settings);
    const merged = mergeManagedBlock(
      existing,
      block,
      IGNORE_MARKER_START,
      IGNORE_MARKER_END
    );
    pushFile(".cursorignore", merged, "Blocks Cursor from indexing Sanctuary & system folders");
  }

  if (settings.syncTargets.claudeIgnore) {
    const existing = existingFiles[".claudeignore"] ?? null;
    const block = renderIgnoreBlock(settings);
    const merged = mergeManagedBlock(
      existing,
      block,
      IGNORE_MARKER_START,
      IGNORE_MARKER_END
    );
    pushFile(".claudeignore", merged, "Blocks Claude tools from scanning Sanctuary & system folders");
  }

  if (settings.syncTargets.geminiIgnore) {
    const existing = existingFiles[".geminiignore"] ?? null;
    const block = renderIgnoreBlock(settings);
    const merged = mergeManagedBlock(
      existing,
      block,
      IGNORE_MARKER_START,
      IGNORE_MARKER_END
    );
    pushFile(".geminiignore", merged, "Blocks Gemini CLI from scanning Sanctuary & system folders");
  }

  if (settings.syncTargets.claudeSettingsJson) {
    const existing = existingFiles[".claude/settings.json"] ?? null;
    const rendered = renderClaudeSettingsJson(existing, settings);
    nextManagedClaudeDenyRules = rendered.managedDenyRules;
    pushFile(
      ".claude/settings.json",
      rendered.content,
      "Enforces hard Read/Edit/Write deny rules in Claude Code"
    );
  }

  return { files, nextManagedClaudeDenyRules };
}

/**
 * Generates a portable JSON boundary manifest for MCP servers and external CLI wrappers.
 */
export function renderMcpPolicyJson(settings: AgentFenceSettings): string {
  const denied = new Set<string>();
  const readOnly = new Set<string>();
  const writable = new Set<string>();

  for (const sysPath of settings.protectedSystemPaths) {
    const clean = normalizeVaultPath(sysPath);
    if (clean) denied.add(`${clean}/`);
  }

  for (const rule of sortFolderRules(settings.folderRules)) {
    const clean = normalizeVaultPath(rule.path);
    if (!clean) continue;
    if (rule.zone === "sanctuary") denied.add(`${clean}/`);
    else if (rule.zone === "reference") readOnly.add(`${clean}/`);
    else writable.add(`${clean}/`);
  }

  const payload = {
    schema: "agentfence/mcp-policy/v1",
    defaultZone: settings.defaultZone,
    frontmatterOverrideKey: settings.frontmatterKey,
    zones: {
      denied: Array.from(denied).sort((a, b) => a.localeCompare(b)),
      readOnly: Array.from(readOnly).sort((a, b) => a.localeCompare(b)),
      writable: Array.from(writable).sort((a, b) => a.localeCompare(b)),
    },
  };

  return `${JSON.stringify(payload, null, 2)}\n`;
}
