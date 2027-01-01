import tsparser from "@typescript-eslint/parser";
import tseslint from "@typescript-eslint/eslint-plugin";
import obsidianmd from "eslint-plugin-obsidianmd";

export default [
  ...obsidianmd.configs.recommended,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parser: tsparser,
      parserOptions: {
        project: "./tsconfig.json",
      },
    },
    plugins: {
      "@typescript-eslint": tseslint,
    },
    rules: {
      // Keep display() for broad Obsidian v1.6.6+ compatibility
      "obsidianmd/settings-tab/prefer-setting-definitions": "off",
      "obsidianmd/ui/sentence-case": [
        "warn",
        {
          brands: [
            "AgentFence",
            "Obsidian",
            "Markdown",
            "YAML",
            "JSON",
            "CLI",
            "MCP",
            "Bases",
            "AGENTS.md",
            "CLAUDE.md",
            "Claude",
            "Claude Code",
            "Claudian",
            "Cursor",
            "Codex",
            "Sanctuary",
            "Reference",
            "Sandbox",
          ],
          acronyms: ["AI", "CLI", "MCP", "API", "UI", "YAML", "JSON"],
          enforceCamelCaseLower: true,
        },
      ],
    },
  },
  {
    ignores: ["node_modules/", "main.js", "*.mjs", "tests/"],
  },
];
