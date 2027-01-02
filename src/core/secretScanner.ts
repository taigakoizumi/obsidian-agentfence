import type { SecretFinding, ZoneType } from "../types";
import { normalizeVaultPath } from "./zoneResolver";

interface SecretRule {
  id: string;
  label: string;
  severity: "high" | "medium";
  pattern: RegExp;
  captureGroup?: number;
  fixedRedaction?: string;
}

const SECRET_RULES: SecretRule[] = [
  {
    id: "private-key",
    label: "Private Key Block",
    severity: "high",
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g,
    fixedRedaction: "[PRIVATE KEY BLOCK]",
  },
  {
    id: "anthropic-key",
    label: "Anthropic API Key",
    severity: "high",
    pattern: /\bsk-ant-(?:api\d{2}-)?[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: "openai-key",
    label: "OpenAI API Key",
    severity: "high",
    pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}\b/g,
  },
  {
    id: "google-api-key",
    label: "Google / Gemini API Key",
    severity: "high",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
  },
  {
    id: "github-token",
    label: "GitHub Token",
    severity: "high",
    pattern: /\b(?:(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g,
  },
  {
    id: "aws-access-key",
    label: "AWS Access Key ID",
    severity: "high",
    pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  },
  {
    id: "slack-token",
    label: "Slack Token",
    severity: "high",
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/g,
  },
  {
    id: "stripe-live-key",
    label: "Stripe Live Key",
    severity: "high",
    pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/g,
  },
  {
    id: "bearer-jwt",
    label: "Bearer JWT Token",
    severity: "medium",
    pattern: /\bBearer\s+(eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,})\b/g,
    captureGroup: 1,
  },
  {
    id: "env-secret",
    label: "API Key / Secret Assignment",
    severity: "medium",
    pattern:
      /\b(?:OPENAI|ANTHROPIC|GEMINI|GOOGLE|CLAUDE|GITHUB|AWS|STRIPE|SUPABASE|SLACK|DISCORD|NOTION|HF|HUGGINGFACE)_[A-Z0-9_]*(?:KEY|TOKEN|SECRET)\s*[:=]\s*["']?([A-Za-z0-9_/+=-]{16,})["']?/g,
    captureGroup: 1,
  },
];

const PLACEHOLDER_RE =
  /(?:your[_-]?|example|placeholder|dummy|sample|fake|replace[_-]?me|changeme|insert[_-]?here|todo|redacted|xxxxxxxx|00000000|12345678|abcdefgh)/i;

export function isLikelyPlaceholder(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 12) return true;
  if (PLACEHOLDER_RE.test(trimmed)) return true;
  // Reject strings made almost entirely of a single repeated character (e.g. sk-aaaaaaaaaaaa...)
  const body = trimmed.replace(/^(?:sk-ant-api\d{2}-|sk-ant-|sk-proj-|sk-|ghp_|github_pat_|AIza|AKIA|ASIA|xox[baprs]-|sk_live_|rk_live_)/, "");
  const uniqueChars = new Set(body.toLowerCase()).size;
  if (body.length >= 10 && uniqueChars <= 3) {
    return true;
  }
  return false;
}

export function redactSecret(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 10) {
    return "***";
  }
  const headLen = Math.min(7, Math.max(4, Math.floor(trimmed.length * 0.2)));
  const tailLen = 4;
  return `${trimmed.slice(0, headLen)}***…${trimmed.slice(-tailLen)}`;
}

export interface SecretScanNoteInput {
  path: string;
  zone: ZoneType;
  content: string;
}

/**
 * Scans a single note's content for high-confidence API keys, tokens, and private keys.
 * Returns at most `maxPerNote` findings with fully redacted snippets.
 */
export function scanContentForSecrets(
  path: string,
  zone: ZoneType,
  content: string,
  maxPerNote = 10
): SecretFinding[] {
  if (zone === "sanctuary" || !content) {
    return [];
  }

  const cleanPath = normalizeVaultPath(path);
  const lines = content.split("\n");
  const findings: SecretFinding[] = [];
  const seenKeys = new Set<string>();

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const lineText = lines[lineIdx];
    if (!lineText || lineText.length > 4000) continue;

    for (const rule of SECRET_RULES) {
      rule.pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = rule.pattern.exec(lineText)) !== null) {
        const candidate =
          rule.captureGroup !== undefined ? (match[rule.captureGroup] ?? "") : match[0];
        if (!candidate) continue;
        if (!rule.fixedRedaction && isLikelyPlaceholder(candidate)) continue;

        const dedupeKey = `${lineIdx}:${candidate}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        findings.push({
          path: cleanPath,
          zone,
          line: lineIdx + 1,
          ruleId: rule.id,
          secretType: rule.label,
          severity: rule.severity,
          redactedMatch: rule.fixedRedaction ?? redactSecret(candidate),
        });

        if (findings.length >= maxPerNote) {
          return findings;
        }
      }
    }
  }

  return findings;
}

/**
 * Scans all AI-readable notes (Reference and Sandbox zones) for accidentally exposed secrets.
 * Sanctuary notes are intentionally skipped because AI agents are blocked from reading them.
 */
export function scanReadableNotesForSecrets(
  notes: SecretScanNoteInput[],
  maxTotalFindings = 100
): SecretFinding[] {
  const all: SecretFinding[] = [];

  for (const note of notes) {
    if (note.zone === "sanctuary") continue;
    const hits = scanContentForSecrets(note.path, note.zone, note.content);
    for (const hit of hits) {
      all.push(hit);
      if (all.length >= maxTotalFindings) {
        return sortFindings(all);
      }
    }
  }

  return sortFindings(all);
}

function sortFindings(findings: SecretFinding[]): SecretFinding[] {
  return [...findings].sort((a, b) => {
    if (a.severity !== b.severity) {
      return a.severity === "high" ? -1 : 1;
    }
    if (a.zone !== b.zone) {
      return a.zone === "sandbox" ? -1 : 1;
    }
    return a.path.localeCompare(b.path) || a.line - b.line;
  });
}
