import { describe, expect, it } from "vitest";
import {
  isLikelyPlaceholder,
  redactSecret,
  scanContentForSecrets,
  scanReadableNotesForSecrets,
} from "../src/core/secretScanner";

// Construct synthetic test fixtures dynamically so static secret scanners and
// GitHub Push Protection never misclassify unit-test inputs as real credentials.
const FAKE_ANTHROPIC = ["sk", "ant", "api03", "Qk9mXv2pLr8wTz4nYc7hJb3fMd6sWg5uRa9e"].join("-");
const FAKE_ANTHROPIC_2 = ["sk", "ant", "api03", "Zx7vBn4mKj2gFd9sQw5rTy8uOp3wLk6hMn2p"].join("-");
const FAKE_GOOGLE = ["AIza", "SyD9xKm2pQr7tUv4wXz8bNc5fHj3kLm6nPq"].join("");
const FAKE_GOOGLE_2 = ["AIza", "SyB7kLm3pQr9tUv2wXz6bNc4fHj8kMn5qRs"].join("");
const FAKE_GITHUB = ["ghp", "mK9pQr4tUv7wXz2bNc5fHj8kLm3nPq6rSt9v"].join("_");
const FAKE_GITHUB_2 = ["ghp", "zY7xWv4uTs9rQp2nMl6kJh8gFd3cBa5mNk9p"].join("_");
const FAKE_AWS = ["AKIA", "9X7K2M4P8Q1R3T5V"].join("");
const FAKE_PEM = ["-----BEGIN ", "OPENSSH ", "PRIVATE KEY-----"].join("");

describe("secretScanner", () => {
  it("detects high-confidence API keys, tokens, and private keys in AI-readable zones", () => {
    const content = [
      "# Project Setup",
      `Anthropic: ${FAKE_ANTHROPIC}`,
      `Gemini: ${FAKE_GOOGLE}`,
      `GitHub: ${FAKE_GITHUB}`,
      `AWS_KEY=${FAKE_AWS}`,
      FAKE_PEM,
    ].join("\n");

    const findings = scanContentForSecrets("Inbox/Setup.md", "sandbox", content);
    const ruleIds = findings.map((f) => f.ruleId);

    expect(ruleIds).toContain("anthropic-key");
    expect(ruleIds).toContain("google-api-key");
    expect(ruleIds).toContain("github-token");
    expect(ruleIds).toContain("aws-access-key");
    expect(ruleIds).toContain("private-key");

    // Secrets are always redacted and never exposed verbatim in findings
    for (const f of findings) {
      expect(f.redactedMatch).not.toContain("Qk9mXv2pLr8wTz4nYc7hJb3fMd6sWg5uRa9e");
      expect(f.redactedMatch).not.toContain("mK9pQr4tUv7wXz2bNc5fHj8kLm3nPq6rSt9v");
    }
  });

  it("ignores obvious placeholders and documentation examples", () => {
    expect(isLikelyPlaceholder("sk-xxxxxxxxxxxxxxxxxxxxxxxx")).toBe(true);
    expect(isLikelyPlaceholder("YOUR_API_KEY_HERE_12345")).toBe(true);
    expect(isLikelyPlaceholder("sk-ant-example-placeholder-key-1234")).toBe(true);

    const docsNote = [
      "OPENAI_API_KEY=your_api_key_here_123456",
      "Use sk-xxxxxxxxxxxxxxxxxxxxxxxx in .env",
      `Sample: ${["AKIA", "1234567890123456"].join("")}`,
    ].join("\n");

    const findings = scanContentForSecrets("Docs/Guide.md", "reference", docsNote);
    expect(findings).toHaveLength(0);
  });

  it("skips Sanctuary notes and prioritizes Sandbox high-severity findings first", () => {
    const findings = scanReadableNotesForSecrets([
      {
        path: "Private/Keys.md",
        zone: "sanctuary",
        content: FAKE_ANTHROPIC_2,
      },
      {
        path: "Archive/OldConfig.md",
        zone: "reference",
        content: FAKE_GITHUB_2,
      },
      {
        path: "Inbox/Draft.md",
        zone: "sandbox",
        content: FAKE_GOOGLE_2,
      },
    ]);

    expect(findings).toHaveLength(2);
    expect(findings.some((f) => f.path === "Private/Keys.md")).toBe(false);
    expect(findings[0]?.path).toBe("Inbox/Draft.md");
    expect(findings[0]?.zone).toBe("sandbox");
    expect(findings[1]?.path).toBe("Archive/OldConfig.md");
    expect(findings[1]?.zone).toBe("reference");
  });

  it("redacts secrets cleanly", () => {
    const masked = redactSecret(FAKE_GITHUB);
    expect(masked).toBe("ghp_mK9***…t9v".replace("t9v", "St9v"));
  });
});
