# AgentFence for Obsidian

Visual AI agent boundary manager, multi-tool policy file syncer, Bases schema publisher, and Sanctuary guard for Obsidian vaults.

![AgentFence Preview](./images/preview.png)

Connect AI coding agents (**Claude Code**, **Codex**, **Gemini CLI**, **Cursor**, **Claudian**, **Obsidian CLI**, and **MCP servers**) to your Obsidian vault without worrying about vault pollution, broken frontmatter schemas, or unintended edits to personal notes.

---

## What's New in v0.2.0
- **`GEMINI.md` & `.geminiignore` sync**: First-class boundary and ignore synchronization for Gemini agents alongside `AGENTS.md`, `CLAUDE.md`, `.cursorignore`, `.claudeignore`, and `.claude/settings.json`.
- **Quick path tester**: Test any vault note or folder path directly in the AgentFence dashboard to see its resolved zone and matching rule.
- **Portable MCP policy JSON**: Copy a structured `denied` / `readOnly` / `writable` policy manifest to your clipboard for MCP servers and CLI wrappers.
- **Out-of-sync status indicator**: Live status bar notice whenever zone rules or `.base` schemas change before syncing.

---

## Why AgentFence?

As Obsidian vaults become persistent memory layers for local AI agents, three friction points show up immediately:

1. **Manual policy sprawl**: Maintaining `AGENTS.md`, `CLAUDE.md`, `.cursorignore`, `.claudeignore`, and `.claude/settings.json` by hand across folders is tedious and falls out of sync.
2. **Prompt & schema drift**: Agents forget which YAML properties your **Obsidian Bases** (`.base` files) rely on, breaking views and filters.
3. **Vault pollution anxiety**: External CLI/MCP tools can silently edit read-only evergreen notes or private journals.

**AgentFence** acts as a lightweight, zero-lock-in, provider-agnostic guardrail layer inside Obsidian—requiring **no API keys and zero network requests**.

---

## Key Features

### 1. Three-Zone Vault Boundary Model
Assign clear access levels via right-click in the File Explorer, the Settings tab, or note frontmatter/tags:

| Zone | Badge | AI Agent Access | Ideal For |
| :--- | :---: | :--- | :--- |
| **Sanctuary** | `LOCK` | No read, no write | Personal journals, finances, private notes |
| **Reference** | `READ` | Read-only (no edits/deletes) | Curated evergreen notes, literature notes, archives |
| **Sandbox** | `EDIT` | Read & write | Inbox, drafts, research staging, agent workspaces |

Resolution precedence: **Protected system paths (`.obsidian/`, `.git/`, `.trash/`) > Frontmatter override (`agent_zone`) > Tag override > Deepest matching folder > Vault default**.

### 2. Non-Destructive Multi-Tool Policy Sync
Generates and keeps your AI boundary files in sync with a preview modal before writing:

- **`AGENTS.md`** — Cross-agent rules & schemas (Codex, Cursor, MCP, generic CLI agents)
- **`CLAUDE.md`** — Claude Code & Claudian rules
- **`.cursorignore`** & **`.claudeignore`** — Excludes Sanctuary & system folders
- **`.claude/settings.json`** — Merges `permissions.deny` rules (`Read`/`Edit`/`Write` for Sanctuary, `Edit`/`Write` for Reference) without touching your existing Claude Code settings

All Markdown and ignore outputs use managed markers (`<!-- AGENTFENCE:START -->` / `<!-- AGENTFENCE:END -->`), preserving any custom rules you write outside them.

### 3. Automatic Obsidian Bases (`.base`) Schema Injection
Scans non-Sanctuary `.base` files in your vault and summarizes their filters, expected frontmatter properties, and formulas directly into `AGENTS.md` and `CLAUDE.md`, automatically compressing output to stay within a configurable line budget (preventing prompt drift).

### 4. Sanctuary Guard (External Edit Detection & One-Click Restore)
Distinguishes trusted in-app edits from external disk modifications (CLI agents, scripts, MCP tools):

- Alerts you immediately when a Sanctuary or Reference note is externally modified, created, or deleted
- Shows a line-by-line diff modal with **Restore snapshot** or **Accept change**
- Optional **Auto-revert Sanctuary edits** mode (disabled by default) that immediately restores Sanctuary files while logging the rejected diff in alert history

### 5. Dashboard & File Explorer Integration
- Dedicated **AgentFence Dashboard** view showing zone counts, policy sync status, guard alerts, folder rules, and detected `.base` schemas
- Subtle `LOCK` / `READ` / `EDIT` badges on configured folders in the File Explorer
- Status bar indicator showing the active note's resolved zone and open guard alerts

---

## Installation

### From Obsidian Community Plugins
Search for **AgentFence** inside **Settings → Community plugins → Browse**, or open `obsidian://show-plugin?id=agentfence`.

### Manual / BRAT Installation
1. Download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub Release (or build locally).
2. Place them in `<YourVault>/.obsidian/plugins/agentfence/`.
3. Enable **AgentFence** in **Settings → Community plugins**.

### Build from Source
```bash
git clone https://github.com/taigakoizumi/obsidian-agentfence.git
cd obsidian-agentfence
npm install
npm run build
```

---

## Development

```bash
npm run dev        # Watch mode with inline sourcemaps
npm run typecheck  # TypeScript strict check
npm run lint       # ESLint + eslint-plugin-obsidianmd checks
npm test           # Vitest unit test suite
npm run build      # Production bundle (outputs main.js)
```

---

## Privacy & Zero Lock-In

- **100% local**: Makes zero network requests and sends no telemetry.
- **Mobile compatible**: Built strictly with Obsidian APIs (`isDesktopOnly: false`).
- **Zero lock-in**: Removing AgentFence leaves behind clean, standard Markdown, YAML frontmatter, ignore files, and JSON configurations.

---

## Related Plugins (Vault Maintenance & AI-Ready Suite)

More 100% local, zero-lock-in Obsidian plugins by the same author:

- **[BaseDoctor](https://github.com/taigakoizumi/obsidian-base-doctor)** — Zero-config Obsidian Bases frontmatter diagnostics, near-miss note rescue, and legacy Dataview migration with preview and batch undo.
- **[RotRadar](https://github.com/taigakoizumi/obsidian-rot-radar)** — Fight AI context rot and stale hub notes with impact-weighted freshness scoring and a native Obsidian Bases view.
- **[VaultDiet](https://github.com/taigakoizumi/obsidian-vault-diet)** — Audit installed plugins for bloat, core feature overlaps, and syntax lock-in, with safe Admonition-to-Callout migration.
- **[Paste Doctor](https://github.com/taigakoizumi/paste-doctor)** — Clean pasted text, rich HTML, and ChatGPT/Claude LaTeX math from PDFs, Word, web pages, and AI chats offline.

## Support Development

If AgentFence helps keep your vault safe with AI agents, you can support ongoing development here:

- [Buy Me a Coffee](https://buymeacoffee.com/taigakoizumi)

---

## License

[MIT](./LICENSE)
