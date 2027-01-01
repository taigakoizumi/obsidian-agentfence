import type { BasePropertySummary, BaseSchemaSummary } from "../types";
import { normalizeVaultPath } from "./zoneResolver";

export type YamlParserFn = (raw: string) => unknown;

interface RawBaseDocument {
  filters?: unknown;
  formulas?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  views?: unknown[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Formats an Obsidian Bases filter expression (string or recursive and/or/not tree)
 * into a concise single-line summary suitable for AI instruction files.
 */
export function summarizeBaseFilters(filters: unknown, depth = 0): string | null {
  if (filters == null) {
    return null;
  }
  if (typeof filters === "string") {
    const trimmed = filters.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(filters)) {
    const parts = filters
      .map((item) => summarizeBaseFilters(item, depth + 1))
      .filter((item): item is string => item !== null);
    return parts.length > 0 ? parts.join(" AND ") : null;
  }
  if (isRecord(filters)) {
    if ("and" in filters && Array.isArray(filters.and)) {
      const parts = filters.and
        .map((item) => summarizeBaseFilters(item, depth + 1))
        .filter((item): item is string => item !== null);
      if (parts.length === 0) return null;
      const joined = parts.join(" AND ");
      return depth > 0 && parts.length > 1 ? `(${joined})` : joined;
    }
    if ("or" in filters && Array.isArray(filters.or)) {
      const parts = filters.or
        .map((item) => summarizeBaseFilters(item, depth + 1))
        .filter((item): item is string => item !== null);
      if (parts.length === 0) return null;
      const joined = parts.join(" OR ");
      return depth > 0 && parts.length > 1 ? `(${joined})` : joined;
    }
    if ("not" in filters) {
      const inner = summarizeBaseFilters(filters.not, depth + 1);
      return inner ? `NOT (${inner})` : null;
    }
  }
  return null;
}

function extractPropertyName(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("file.") || trimmed.startsWith("formula.")) {
    return null;
  }
  if (trimmed.startsWith("note.")) {
    return trimmed.slice("note.".length).trim() || null;
  }
  return trimmed;
}

function extractPropertiesFromFilterText(filterText: string | null): string[] {
  if (!filterText) return [];
  const found = new Set<string>();

  const notePrefixRegex = /\bnote\.([a-zA-Z_][\w-]*)/g;
  let match: RegExpExecArray | null = notePrefixRegex.exec(filterText);
  while (match !== null) {
    found.add(match[1]);
    match = notePrefixRegex.exec(filterText);
  }

  const comparisonRegex =
    /(?:^|[\s(])([a-zA-Z_][\w-]*)\s*(?:==|!=|>=|<=|>|<|\.(?:contains|containsAny|containsAll|isEmpty)\s*\()/g;
  match = comparisonRegex.exec(filterText);
  while (match !== null) {
    const candidate = match[1];
    if (
      candidate !== "file" &&
      candidate !== "formula" &&
      candidate !== "note" &&
      candidate !== "AND" &&
      candidate !== "OR" &&
      candidate !== "NOT" &&
      candidate !== "true" &&
      candidate !== "false"
    ) {
      found.add(candidate);
    }
    match = comparisonRegex.exec(filterText);
  }

  return Array.from(found);
}

function getBaseDisplayName(vaultPath: string): string {
  const normalized = normalizeVaultPath(vaultPath);
  const segments = normalized.split("/");
  const filename = segments[segments.length - 1] ?? normalized;
  return filename.replace(/\.base$/i, "");
}

/**
 * Pure parser for Obsidian `.base` YAML files.
 * Accepts a pluggable YAML parser so unit tests run cleanly without Obsidian runtime.
 */
export function parseBaseContent(
  vaultPath: string,
  rawYaml: string,
  yamlParser: YamlParserFn
): BaseSchemaSummary | null {
  let parsed: unknown;
  try {
    parsed = yamlParser(rawYaml);
  } catch {
    return null;
  }

  if (!isRecord(parsed)) {
    return null;
  }

  const doc = parsed as RawBaseDocument;
  const filterSummary = summarizeBaseFilters(doc.filters);
  const propertyMap = new Map<string, BasePropertySummary>();

  if (isRecord(doc.properties)) {
    for (const [rawKey, rawMeta] of Object.entries(doc.properties)) {
      const propName = extractPropertyName(rawKey);
      if (!propName) continue;
      let displayName: string | undefined;
      if (isRecord(rawMeta) && typeof rawMeta.displayName === "string") {
        displayName = rawMeta.displayName.trim() || undefined;
      }
      propertyMap.set(propName, { name: propName, displayName });
    }
  }

  const views: string[] = [];
  if (Array.isArray(doc.views)) {
    for (const rawView of doc.views) {
      if (!isRecord(rawView)) continue;
      const viewType = typeof rawView.type === "string" ? rawView.type.trim() : "view";
      const viewName = typeof rawView.name === "string" ? rawView.name.trim() : "";
      views.push(viewName ? `${viewType} (${viewName})` : viewType);

      if (Array.isArray(rawView.order)) {
        for (const item of rawView.order) {
          if (typeof item !== "string") continue;
          const propName = extractPropertyName(item);
          if (propName && !propertyMap.has(propName)) {
            propertyMap.set(propName, { name: propName });
          }
        }
      }

      if (rawView.filters) {
        const viewFilter = summarizeBaseFilters(rawView.filters);
        for (const propName of extractPropertiesFromFilterText(viewFilter)) {
          if (!propertyMap.has(propName)) {
            propertyMap.set(propName, { name: propName });
          }
        }
      }
    }
  }

  for (const propName of extractPropertiesFromFilterText(filterSummary)) {
    if (!propertyMap.has(propName)) {
      propertyMap.set(propName, { name: propName });
    }
  }

  const formulas = isRecord(doc.formulas)
    ? Object.keys(doc.formulas).sort((a, b) => a.localeCompare(b))
    : [];

  const properties = Array.from(propertyMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return {
    path: normalizeVaultPath(vaultPath),
    name: getBaseDisplayName(vaultPath),
    filterSummary,
    properties,
    formulas,
    views,
  };
}
