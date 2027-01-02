import type { AgentFenceSettings, ZoneType } from "./types";

export const VIEW_TYPE_DASHBOARD = "agentfence-dashboard-view";

export const MARKDOWN_MARKER_START = "<!-- AGENTFENCE:START -->";
export const MARKDOWN_MARKER_END = "<!-- AGENTFENCE:END -->";

export const IGNORE_MARKER_START = "# >>> AgentFence managed (do not edit manually)";
export const IGNORE_MARKER_END = "# <<< AgentFence managed";

export const CURSOR_MDC_DEFAULT_HEADER = [
  "---",
  "description: AgentFence vault permission zones and Obsidian Bases frontmatter conventions",
  "alwaysApply: true",
  "---",
  "",
  "# Cursor Vault Rules",
].join("\n");

export interface ZoneMeta {
  id: ZoneType;
  label: string;
  shortLabel: string;
  badgeText: string;
  icon: string;
  description: string;
  agentAccessSummary: string;
}

export const ZONE_METADATA: Record<ZoneType, ZoneMeta> = {
  sanctuary: {
    id: "sanctuary",
    label: "Sanctuary",
    shortLabel: "Sanctuary",
    badgeText: "LOCK",
    icon: "lock",
    description: "Human-only space. Agents must neither read nor modify files here.",
    agentAccessSummary: "NO READ / NO WRITE (strictly off-limits)",
  },
  reference: {
    id: "reference",
    label: "Reference",
    shortLabel: "Reference",
    badgeText: "READ",
    icon: "book-open",
    description: "Curated knowledge. Agents may read for context, but must not edit without explicit approval.",
    agentAccessSummary: "READ-ONLY (do not modify, rename, or delete)",
  },
  sandbox: {
    id: "sandbox",
    label: "Sandbox",
    shortLabel: "Sandbox",
    badgeText: "EDIT",
    icon: "flask-conical",
    description: "Collaborative area. Agents may create, draft, and edit notes following vault conventions.",
    agentAccessSummary: "READ & WRITE (follow frontmatter and Bases conventions)",
  },
};

export const ZONE_ORDER: ZoneType[] = ["sanctuary", "reference", "sandbox"];

export const DEFAULT_SETTINGS: AgentFenceSettings = {
  defaultZone: "reference",
  folderRules: [
    {
      path: "Private",
      zone: "sanctuary",
      note: "Personal reflections and private notes",
    },
    {
      path: "Journal",
      zone: "sanctuary",
      note: "Daily journal written by human",
    },
    {
      path: "Inbox",
      zone: "sandbox",
      note: "Drafts, triage items, and agent-assisted captures",
    },
  ],
  frontmatterKey: "agent_zone",
  sanctuaryTags: ["agent/sanctuary", "private"],
  referenceTags: ["agent/reference", "evergreen"],
  sandboxTags: ["agent/sandbox"],
  protectedSystemPaths: [".trash", ".git"],
  syncTargets: {
    agentsMd: true,
    claudeMd: true,
    geminiMd: true,
    cursorRulesMdc: true,
    copilotInstructionsMd: true,
    cursorIgnore: true,
    claudeIgnore: true,
    geminiIgnore: true,
    claudeSettingsJson: true,
  },
  autoSyncOnRuleChange: false,
  includeBasesSchemas: true,
  maxGeneratedLines: 140,
  customGuidelines: [
    "- Preserve existing YAML frontmatter keys and wikilinks (`[[Note]]`).",
    "- Never invent facts or overwrite human-written sections without being asked.",
    "- When unsure whether an edit is allowed, propose a diff or create a draft inside a Sandbox folder.",
  ].join("\n"),
  showExplorerBadges: true,
  showStatusBar: true,
  guard: {
    enabled: true,
    guardSanctuary: true,
    guardReference: true,
    autoRevertSanctuary: false,
    internalEditWindowMs: 3000,
    maxSnapshotSizeKb: 512,
    maxViolationHistory: 50,
  },
  managedClaudeDenyRules: [],
  lastSyncedAt: null,
};
