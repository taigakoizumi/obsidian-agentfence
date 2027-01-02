import type { App } from "obsidian";
import type {
  AgentFenceSettings,
  BaseSchemaSummary,
  RenderedPolicyFile,
  SyncStatusItem,
} from "../types";
import { scanVaultBases } from "./baseSchemaScanner";
import { renderAllPolicyFiles } from "./policyRenderer";
import { normalizeVaultPath, resolveZone } from "./zoneResolver";

export const ALL_SYNC_TARGET_PATHS = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursor/rules/agentfence.mdc",
  ".github/copilot-instructions.md",
  ".cursorignore",
  ".claudeignore",
  ".geminiignore",
  ".claude/settings.json",
] as const;

export interface SyncExecutionResult {
  writtenPaths: string[];
  unchangedPaths: string[];
  renderedFiles: RenderedPolicyFile[];
  nextManagedClaudeDenyRules: string[];
  bases: BaseSchemaSummary[];
}

export class PolicySyncService {
  constructor(
    private app: App,
    private markInternalWrite?: (path: string) => void
  ) {}

  public async readExistingPolicyFiles(): Promise<Record<string, string | null>> {
    const adapter = this.app.vault.adapter;
    const result: Record<string, string | null> = {};

    for (const targetPath of ALL_SYNC_TARGET_PATHS) {
      try {
        const exists = await adapter.exists(targetPath);
        result[targetPath] = exists ? await adapter.read(targetPath) : null;
      } catch {
        result[targetPath] = null;
      }
    }

    return result;
  }

  public async scanEligibleBases(settings: AgentFenceSettings): Promise<BaseSchemaSummary[]> {
    if (!settings.includeBasesSchemas) {
      return [];
    }
    return scanVaultBases(this.app, (basePath) => {
      const resolved = resolveZone(basePath, settings);
      return resolved.zone === "sanctuary";
    });
  }

  public async previewSync(settings: AgentFenceSettings): Promise<{
    renderedFiles: RenderedPolicyFile[];
    nextManagedClaudeDenyRules: string[];
    bases: BaseSchemaSummary[];
  }> {
    const [existingFiles, bases] = await Promise.all([
      this.readExistingPolicyFiles(),
      this.scanEligibleBases(settings),
    ]);

    const { files, nextManagedClaudeDenyRules } = renderAllPolicyFiles({
      settings,
      bases,
      existingFiles,
    });

    return {
      renderedFiles: files,
      nextManagedClaudeDenyRules,
      bases,
    };
  }

  public async getSyncStatuses(settings: AgentFenceSettings): Promise<{
    statuses: SyncStatusItem[];
    bases: BaseSchemaSummary[];
  }> {
    const { renderedFiles, bases } = await this.previewSync(settings);
    const byPath = new Map(renderedFiles.map((file) => [file.path, file]));

    const targetEnabled: Record<string, { enabled: boolean; purpose: string }> = {
      "AGENTS.md": {
        enabled: settings.syncTargets.agentsMd,
        purpose: "Cross-agent boundary & schema instructions",
      },
      "CLAUDE.md": {
        enabled: settings.syncTargets.claudeMd,
        purpose: "Claude Code & Claudian vault instructions",
      },
      "GEMINI.md": {
        enabled: settings.syncTargets.geminiMd,
        purpose: "Gemini CLI & agent vault instructions",
      },
      ".cursor/rules/agentfence.mdc": {
        enabled: settings.syncTargets.cursorRulesMdc,
        purpose: "Cursor always-apply MDC boundary & Bases schema rules",
      },
      ".github/copilot-instructions.md": {
        enabled: settings.syncTargets.copilotInstructionsMd,
        purpose: "GitHub Copilot & VS Code agent vault instructions",
      },
      ".cursorignore": {
        enabled: settings.syncTargets.cursorIgnore,
        purpose: "Cursor ignore rules for Sanctuary paths",
      },
      ".claudeignore": {
        enabled: settings.syncTargets.claudeIgnore,
        purpose: "Claude ignore rules for Sanctuary paths",
      },
      ".geminiignore": {
        enabled: settings.syncTargets.geminiIgnore,
        purpose: "Gemini ignore rules for Sanctuary paths",
      },
      ".claude/settings.json": {
        enabled: settings.syncTargets.claudeSettingsJson,
        purpose: "Claude Code permissions.deny rules",
      },
    };

    const statuses: SyncStatusItem[] = ALL_SYNC_TARGET_PATHS.map((path) => {
      const rendered = byPath.get(path);
      const info = targetEnabled[path];
      return {
        path,
        enabled: info.enabled,
        exists: rendered ? rendered.exists : false,
        inSync: rendered ? rendered.exists && !rendered.changed : false,
        lineCount: rendered ? rendered.lineCount : 0,
        purpose: rendered ? rendered.purpose : info.purpose,
      };
    });

    return { statuses, bases };
  }

  public async executeSync(settings: AgentFenceSettings): Promise<SyncExecutionResult> {
    const { renderedFiles, nextManagedClaudeDenyRules, bases } =
      await this.previewSync(settings);

    const adapter = this.app.vault.adapter;
    const writtenPaths: string[] = [];
    const unchangedPaths: string[] = [];

    for (const file of renderedFiles) {
      if (!file.changed && file.exists) {
        unchangedPaths.push(file.path);
        continue;
      }

      const normalized = normalizeVaultPath(file.path);
      const segments = normalized.split("/");
      if (segments.length > 1) {
        let currentDir = "";
        for (let i = 0; i < segments.length - 1; i += 1) {
          currentDir = currentDir ? `${currentDir}/${segments[i]}` : segments[i];
          const dirExists = await adapter.exists(currentDir);
          if (!dirExists) {
            await adapter.mkdir(currentDir);
          }
        }
      }

      this.markInternalWrite?.(normalized);
      await adapter.write(normalized, file.content);
      writtenPaths.push(normalized);
    }

    return {
      writtenPaths,
      unchangedPaths,
      renderedFiles,
      nextManagedClaudeDenyRules,
      bases,
    };
  }
}
