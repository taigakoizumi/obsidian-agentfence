export type ZoneType = "sanctuary" | "reference" | "sandbox";

export type RuleSource =
  | "system"
  | "frontmatter"
  | "tag"
  | "folder"
  | "default";

export interface FolderZoneRule {
  /** Vault-relative folder path without leading/trailing slashes (e.g. "Private/Journal") */
  path: string;
  zone: ZoneType;
  /** Optional human note included in generated AGENTS.md / CLAUDE.md */
  note?: string;
}

export interface SyncTargetsConfig {
  agentsMd: boolean;
  claudeMd: boolean;
  geminiMd: boolean;
  cursorRulesMdc: boolean;
  copilotInstructionsMd: boolean;
  cursorIgnore: boolean;
  claudeIgnore: boolean;
  geminiIgnore: boolean;
  claudeSettingsJson: boolean;
}

export interface GuardConfig {
  enabled: boolean;
  /** Monitor Sanctuary zone files for external edits */
  guardSanctuary: boolean;
  /** Monitor Reference zone files for external edits */
  guardReference: boolean;
  /**
   * Automatically revert external modifications to Sanctuary files while keeping
   * the rejected diff in violation history. Disabled by default for safety.
   */
  autoRevertSanctuary: boolean;
  /** Time window (ms) after an in-app editor-change event treated as a human edit */
  internalEditWindowMs: number;
  /** Maximum text file size (KB) kept in snapshot memory */
  maxSnapshotSizeKb: number;
  /** Maximum number of violation events kept in memory/history */
  maxViolationHistory: number;
}

export interface AgentFenceSettings {
  defaultZone: ZoneType;
  folderRules: FolderZoneRule[];
  /** Frontmatter key that overrides a note's zone (e.g. "agent_zone") */
  frontmatterKey: string;
  /** Tags that force a note into a specific zone */
  sanctuaryTags: string[];
  referenceTags: string[];
  sandboxTags: string[];
  /** System paths always treated as Sanctuary and denied to agents */
  protectedSystemPaths: string[];
  syncTargets: SyncTargetsConfig;
  /** Automatically sync policy files whenever folder rules or settings change */
  autoSyncOnRuleChange: boolean;
  /** Scan vault .base files and inject concise schema conventions into instruction files */
  includeBasesSchemas: boolean;
  /** Soft line budget for the managed instruction block to prevent prompt drift */
  maxGeneratedLines: number;
  /** Additional custom behavioral guidelines appended inside the managed block */
  customGuidelines: string;
  /** Show subtle zone badges on folders in the File Explorer */
  showExplorerBadges: boolean;
  /** Show the active note's zone in the status bar */
  showStatusBar: boolean;
  guard: GuardConfig;
  /** Previously managed entries inside .claude/settings.json permissions.deny for clean updates */
  managedClaudeDenyRules: string[];
  /** ISO timestamp of the last successful sync */
  lastSyncedAt: string | null;
}

export interface ZoneResolution {
  zone: ZoneType;
  source: RuleSource;
  matchedPattern: string;
  note?: string;
}

export interface NoteZoneMetadata {
  tags?: string[];
  frontmatter?: Record<string, unknown> | null;
}

export interface BasePropertySummary {
  name: string;
  displayName?: string;
  inferredType?: string;
}

export interface BaseSchemaSummary {
  /** Vault-relative path to the .base file */
  path: string;
  /** Display name derived from file basename */
  name: string;
  /** Compact representation of top-level filters */
  filterSummary: string | null;
  /** Properties referenced in properties/views/filters */
  properties: BasePropertySummary[];
  /** Formula names defined in the .base file */
  formulas: string[];
  /** View types & names (e.g. "Table (All)", "Cards (Gallery)") */
  views: string[];
}

export interface RenderedPolicyFile {
  /** Vault-relative path (e.g. "AGENTS.md", ".claude/settings.json") */
  path: string;
  /** Generated managed content ready to write (already merged with existing content) */
  content: string;
  /** Whether the output differs from the currently persisted file */
  changed: boolean;
  /** Whether the file already exists on disk */
  exists: boolean;
  /** Line count of the full resulting file */
  lineCount: number;
  /** Human-readable summary of what this target controls */
  purpose: string;
}

export interface SyncStatusItem {
  path: string;
  enabled: boolean;
  exists: boolean;
  inSync: boolean;
  lineCount: number;
  purpose: string;
}

export interface DiffLine {
  type: "context" | "added" | "removed";
  text: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export type ViolationKind = "modified" | "deleted" | "created";
export type ViolationStatus = "open" | "reverted" | "accepted" | "auto-reverted";

export interface ViolationEvent {
  id: string;
  timestamp: string;
  path: string;
  zone: ZoneType;
  kind: ViolationKind;
  status: ViolationStatus;
  beforeContent: string | null;
  afterContent: string | null;
  addedLines: number;
  removedLines: number;
  diffPreview: DiffLine[];
}

export interface SecretFinding {
  path: string;
  zone: ZoneType;
  line: number;
  ruleId: string;
  secretType: string;
  severity: "high" | "medium";
  redactedMatch: string;
}

export interface VaultZoneStats {
  sanctuaryFiles: number;
  referenceFiles: number;
  sandboxFiles: number;
  totalFiles: number;
  folderRuleCount: number;
  baseCount: number;
  openViolations: number;
  exposedSecrets: number;
}
