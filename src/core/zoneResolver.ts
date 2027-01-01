import type {
  AgentFenceSettings,
  FolderZoneRule,
  NoteZoneMetadata,
  ZoneResolution,
  ZoneType,
} from "../types";

const VALID_ZONES = new Set<string>(["sanctuary", "reference", "sandbox"]);

const ZONE_RESTRICTIVENESS: Record<ZoneType, number> = {
  sanctuary: 3,
  reference: 2,
  sandbox: 1,
};

export function isZoneType(value: unknown): value is ZoneType {
  return typeof value === "string" && VALID_ZONES.has(value.toLowerCase().trim());
}

export function parseZoneType(value: unknown): ZoneType | null {
  if (typeof value !== "string") {
    return null;
  }
  const normalized = value.toLowerCase().trim();
  if (VALID_ZONES.has(normalized)) {
    return normalized as ZoneType;
  }
  return null;
}

/**
 * Normalizes a vault-relative path: converts backslashes, removes duplicate
 * slashes, and trims leading/trailing slashes.
 */
export function normalizeVaultPath(rawPath: string): string {
  const unified = rawPath.replace(/\\/g, "/").replace(/\/+/g, "/").trim();
  const trimmed = unified.replace(/^\/+/, "").replace(/\/+$/, "");
  if (trimmed === "." || trimmed === "") {
    return "";
  }
  return trimmed.replace(/^\.\//, "");
}

export function normalizeTag(rawTag: string): string {
  return rawTag.trim().replace(/^#+/, "").toLowerCase();
}

/**
 * Checks whether targetPath equals prefix or is nested strictly inside prefix.
 */
export function pathMatchesPrefix(targetPath: string, prefix: string): boolean {
  const cleanTarget = normalizeVaultPath(targetPath);
  const cleanPrefix = normalizeVaultPath(prefix);
  if (!cleanPrefix) {
    return false;
  }
  return cleanTarget === cleanPrefix || cleanTarget.startsWith(`${cleanPrefix}/`);
}

function tagMatchesList(noteTags: string[], configuredTags: string[]): string | null {
  if (noteTags.length === 0 || configuredTags.length === 0) {
    return null;
  }
  const normalizedConfigured = configuredTags
    .map(normalizeTag)
    .filter((tag) => tag.length > 0);

  for (const rawNoteTag of noteTags) {
    const noteTag = normalizeTag(rawNoteTag);
    if (!noteTag) continue;
    for (const pattern of normalizedConfigured) {
      if (noteTag === pattern || noteTag.startsWith(`${pattern}/`)) {
        return `#${pattern}`;
      }
    }
  }
  return null;
}

/**
 * Resolves the effective AgentFence zone for a file or folder.
 *
 * Precedence (highest to lowest):
 * 1. Protected system paths (always Sanctuary)
 * 2. Note frontmatter override (e.g. `agent_zone: sanctuary`)
 * 3. Note tag overrides (strictest wins: Sanctuary > Reference > Sandbox)
 * 4. Folder path rules (deepest matching folder prefix wins; stricter wins ties)
 * 5. Vault default zone
 */
export function resolveZone(
  filePath: string,
  settings: AgentFenceSettings,
  metadata?: NoteZoneMetadata
): ZoneResolution {
  const normalizedTarget = normalizeVaultPath(filePath);

  // 1. System paths are always locked as Sanctuary
  for (const sysPath of settings.protectedSystemPaths) {
    const cleanSys = normalizeVaultPath(sysPath);
    if (cleanSys && pathMatchesPrefix(normalizedTarget, cleanSys)) {
      return {
        zone: "sanctuary",
        source: "system",
        matchedPattern: cleanSys,
        note: "Protected system directory",
      };
    }
  }

  // 2. Frontmatter explicit override
  if (metadata?.frontmatter && settings.frontmatterKey.trim().length > 0) {
    const key = settings.frontmatterKey.trim();
    const rawValue = metadata.frontmatter[key];
    const parsed = parseZoneType(rawValue);
    if (parsed) {
      return {
        zone: parsed,
        source: "frontmatter",
        matchedPattern: `${key}: ${parsed}`,
      };
    }
  }

  // 3. Tag override (strictest zone takes precedence)
  const noteTags = metadata?.tags ?? [];
  if (noteTags.length > 0) {
    const sanctuaryMatch = tagMatchesList(noteTags, settings.sanctuaryTags);
    if (sanctuaryMatch) {
      return {
        zone: "sanctuary",
        source: "tag",
        matchedPattern: sanctuaryMatch,
      };
    }
    const referenceMatch = tagMatchesList(noteTags, settings.referenceTags);
    if (referenceMatch) {
      return {
        zone: "reference",
        source: "tag",
        matchedPattern: referenceMatch,
      };
    }
    const sandboxMatch = tagMatchesList(noteTags, settings.sandboxTags);
    if (sandboxMatch) {
      return {
        zone: "sandbox",
        source: "tag",
        matchedPattern: sandboxMatch,
      };
    }
  }

  // 4. Folder path rules (longest/deepest matching prefix wins)
  let bestRule: FolderZoneRule | null = null;
  let bestPathLength = -1;

  for (const rule of settings.folderRules) {
    const cleanRulePath = normalizeVaultPath(rule.path);
    if (!cleanRulePath) continue;

    if (pathMatchesPrefix(normalizedTarget, cleanRulePath)) {
      const length = cleanRulePath.length;
      if (
        length > bestPathLength ||
        (length === bestPathLength &&
          bestRule !== null &&
          ZONE_RESTRICTIVENESS[rule.zone] > ZONE_RESTRICTIVENESS[bestRule.zone])
      ) {
        bestRule = { ...rule, path: cleanRulePath };
        bestPathLength = length;
      }
    }
  }

  if (bestRule) {
    return {
      zone: bestRule.zone,
      source: "folder",
      matchedPattern: bestRule.path,
      note: bestRule.note,
    };
  }

  // 5. Fallback default zone
  return {
    zone: settings.defaultZone,
    source: "default",
    matchedPattern: "(vault default)",
  };
}

export function getDirectFolderRule(
  rules: FolderZoneRule[],
  folderPath: string
): FolderZoneRule | undefined {
  const normalized = normalizeVaultPath(folderPath);
  return rules.find((rule) => normalizeVaultPath(rule.path) === normalized);
}

export function upsertFolderRule(
  rules: FolderZoneRule[],
  folderPath: string,
  zone: ZoneType,
  note?: string
): FolderZoneRule[] {
  const normalized = normalizeVaultPath(folderPath);
  if (!normalized) {
    return [...rules];
  }

  const next = rules.filter((rule) => normalizeVaultPath(rule.path) !== normalized);
  next.push({
    path: normalized,
    zone,
    note: note?.trim() ? note.trim() : undefined,
  });

  return sortFolderRules(next);
}

export function removeFolderRule(
  rules: FolderZoneRule[],
  folderPath: string
): FolderZoneRule[] {
  const normalized = normalizeVaultPath(folderPath);
  return rules.filter((rule) => normalizeVaultPath(rule.path) !== normalized);
}

export function sortFolderRules(rules: FolderZoneRule[]): FolderZoneRule[] {
  return [...rules].sort((a, b) => {
    const zoneDiff = ZONE_RESTRICTIVENESS[b.zone] - ZONE_RESTRICTIVENESS[a.zone];
    if (zoneDiff !== 0) {
      return zoneDiff;
    }
    return normalizeVaultPath(a.path).localeCompare(normalizeVaultPath(b.path));
  });
}
