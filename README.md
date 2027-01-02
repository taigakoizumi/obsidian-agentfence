# AgentFence for Obsidian

Visual AI agent boundary manager, multi-tool policy file syncer, Bases schema publisher, exposed secret scanner, and Sanctuary guard for Obsidian vaults.

![AgentFence v0.3.0 10-second workflow demo](./images/demo.gif)

Connect AI coding agents (**Claude Code**, **Codex**, **Gemini CLI**, **Cursor**, **GitHub Copilot**, **Claudian**, **Obsidian CLI**, and **MCP servers**) to your Obsidian vault without worrying about vault pollution, accidental API key leaks, broken frontmatter schemas, or unintended edits to personal notes.

---

## What's New in v0.3.0
- **`.cursor/rules/agentfence.mdc` & `.github/copilot-instructions.md` sync**: Automatically generates Cursor's modern always-apply MDC rules (`alwaysApply: true`) and GitHub Copilot instructions alongside `AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, ignore files, and `.claude/settings.json`—creating nested directories cleanly without touching your custom rules outside managed markers.
- **Secret & API key exposure scanner (AI-readable zones)**: Scans `Reference` and `Sandbox` notes locally for accidentally exposed Anthropic, OpenAI, Google/Gemini, GitHub, AWS, Slack, Stripe, JWT, and PEM private keys (skipping placeholders and Sanctuary notes), displaying redacted alerts in the dashboard & status bar with one-click **Lock** (`agent_zone: sanctuary`) remediation.
- **10-second animated workflow demo**: Full visual walkthrough of zone boundaries, multi-tool policy sync, secret lock, and Sanctuary Guard restore.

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
- **`GEMINI.md`** — Gemini CLI & agent rules
- **`.cursor/rules/agentfence.mdc`** — Cursor always-apply MDC rule file (`alwaysApply: true`)
- **`.github/copilot-instructions.md`** — GitHub Copilot & VS Code agent instructions
- **`.cursorignore`**, **`.claudeignore`**, & **`.geminiignore`** — Excludes Sanctuary & system folders
- **`.claude/settings.json`** — Merges `permissions.deny` rules (`Read`/`Edit`/`Write` for Sanctuary, `Edit`/`Write` for Reference) without touching your existing Claude Code settings

All Markdown, MDC, and ignore outputs use managed markers (`<!-- AGENTFENCE:START -->` / `<!-- AGENTFENCE:END -->`), preserving any custom rules you write outside them.

### 3. Exposed Secret Scanner (AI-Readable Zones)
Scans `Reference` and `Sandbox` notes 100% locally for accidentally exposed API keys, tokens, and private keys before AI agents can read them—with redacted dashboard alerts and one-click **Lock** to move exposed notes into Sanctuary (`agent_zone: sanctuary`).

### 4. Automatic Obsidian Bases (`.base`) Schema Injection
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

## Related Plugins (AI & Bases Vault Suite / Utilities)

All plugins below are **100% local, zero-lock-in, mobile-friendly**, and available in Obsidian Community Plugins:

### AI & Bases Vault Maintenance Suite (4-Plugin Suite)

| Plugin | Role in your vault | Install |
| :--- | :--- | :--- |
| **AgentFence** *(this plugin)* | AI permission zones (`Sanctuary`/`Reference`/`Sandbox`), 9-target policy sync (Claude/Cursor MDC/Copilot/Gemini), exposed secret scanner & external-edit guard. | `obsidian://show-plugin?id=agentfence` |
| **[BaseDoctor](https://github.com/taigakoizumi/obsidian-base-doctor)** | Zero-config Bases frontmatter diagnostics (`AND`/`OR`/`NOT`), near-miss note rescue, Dataview `TABLE` → `.base` converter & batch undo. | `obsidian://show-plugin?id=base-doctor` |
| **[VaultDiet](https://github.com/taigakoizumi/obsidian-vault-diet)** | Audit installed plugins for bloat, 30+ core overlaps (v1.16), disabled leftovers & syntax lock-in, plus Admonition → Callout migration. | `obsidian://show-plugin?id=vault-diet` |
| **[RotRadar](https://github.com/taigakoizumi/obsidian-rot-radar)** | Fight AI context rot with a native Bases view, 5-minute single-card review, folder/tag half-lives, critical note banners & AgentFence zone synergy. | `obsidian://show-plugin?id=rot-radar` |

### Everyday Utilities

| Plugin | What it does | Install |
| :--- | :--- | :--- |
| **[Paste Doctor](https://github.com/taigakoizumi/paste-doctor)** | Clean pasted text, rich HTML, and ChatGPT/Claude LaTeX math, preambles, emojis & full-width alnum from PDFs, Word, web pages, and AI chats offline. | `obsidian://show-plugin?id=paste-doctor` |
| **[Folder Peek](https://github.com/taigakoizumi/folder-peek)** | Preview any folder on hover or long-press with note/PDF/Bases/Canvas counts, recent edits, inline task completion & in-folder search. | `obsidian://show-plugin?id=folder-peek` |
| **[Todays Home](https://github.com/taigakoizumi/todays-home)** | Standalone daily dashboard & sidebar uniting today's schedule, Daily Notes, free focus slots, open tasks & URI quick capture. | `obsidian://show-plugin?id=todays-home` |

## Support Development

If AgentFence helps keep your vault safe with AI agents, you can support ongoing development here:

- [Buy Me a Coffee](https://buymeacoffee.com/taigakoizumi)

---

## License

[MIT](./LICENSE)
