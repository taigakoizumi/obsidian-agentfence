import type { App, TFile } from "obsidian";
import { parseYaml } from "obsidian";
import type { BaseSchemaSummary } from "../types";
import { parseBaseContent } from "./baseSchemaParser";

export { parseBaseContent, summarizeBaseFilters } from "./baseSchemaParser";

/**
 * Scans all `.base` files in the Obsidian vault (excluding Sanctuary paths).
 */
export async function scanVaultBases(
  app: App,
  excludePredicate?: (path: string) => boolean
): Promise<BaseSchemaSummary[]> {
  const baseFiles: TFile[] = app.vault
    .getFiles()
    .filter((file) => file.extension.toLowerCase() === "base")
    .sort((a, b) => a.path.localeCompare(b.path));

  const results: BaseSchemaSummary[] = [];

  for (const file of baseFiles) {
    if (excludePredicate && excludePredicate(file.path)) {
      continue;
    }
    try {
      const content = await app.vault.cachedRead(file);
      const summary = parseBaseContent(file.path, content, parseYaml);
      if (summary) {
        results.push(summary);
      }
    } catch {
      // Skip unreadable base files without failing the entire scan
    }
  }

  return results;
}
