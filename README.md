# ⚡ Zenith — Local AI Agent

A fully local AI agent modelled on the Claude Code architecture revealed by the March 31, 2026 source leak.
Runs entirely on your machine using **qwen2.5-coder:14b** (or any Ollama model). Zero cloud calls.

---

## Prerequisites

| Requirement | Version |
|---|---|
| Node.js | 20+ |
| Ollama | latest |
| Model | `qwen2.5-coder:14b-instruct-q4_K_M` |

---

## Install

```bash
# 1. Clone / unzip the zenith folder, then:
cd zenith
chmod +x install.sh
./install.sh
```

The installer will:
- Install npm dependencies
- Create a global `zenith` command
- Check Ollama is installed
- Offer to pull the model if missing

**Manual alias** (alternative):
```bash
echo "alias zenith='npx tsx /path/to/zenith/src/index.ts'" >> ~/.zshrc
source ~/.zshrc
```

---

## Usage

```bash
# Start Ollama (once, in background)
ollama serve

# Navigate to any project
cd ~/my-project

# Launch Zenith
zenith
```

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                      CLI (index.ts)                          │
│   User input → QueryEngine → Tools → Response               │
└────────────────────────┬────────────────────────────────────┘
                         │
        ┌────────────────┼──────────────────┐
        ▼                ▼                  ▼
  ┌──────────┐   ┌──────────────┐   ┌──────────────┐
  │  Memory  │   │  7 Tools     │   │  Permission  │
  │  System  │   │              │   │  Engine      │
  └──────────┘   └──────────────┘   └──────────────┘
       │
  Three layers (leaked Claude Code architecture):
  ├── MEMORY.md          Layer 1: Always loaded, ~150 chars/line
  ├── topic files        Layer 2: Loaded on demand
  └── session logs       Layer 3: Grep-searched selectively
       │
  ┌────┴──────────┐    ┌──────────────┐
  │ Dream Engine  │    │    KAIROS    │
  │ (autoDream)   │    │  (proactive  │
  │               │    │   daemon)    │
  └───────────────┘    └──────────────┘
```

---

## Commands

| Command | Description |
|---|---|
| `/help` | Show all commands |
| `/exit` | Exit Zenith |
| `/clear` | Clear conversation history |
| `/compact` | Summarise + compress old history |
| `/memory` | Show memory index and topic files |
| `/dream` | Run memory consolidation (Dream engine) |
| `/init` | Create `ZENITH.md` project instructions |
| `/reload` | Reload `ZENITH.md` and memory into prompt |
| `/kairos` | Show KAIROS proactive agent status |
| `/kairos start` | Enable proactive background agent |
| `/kairos stop` | Disable proactive background agent |
| `/model [name]` | Show or change model |
| `/tools` | List available tools |
| `/permissions` | Show permission settings |
| `/session` | Show session info |
| `/project` | Show project paths |

---

## Tools

| Tool | Description |
|---|---|
| `read_file` | Read file with optional line range |
| `write_file` | Create or overwrite files |
| `edit_file` | Surgical str_replace (unique match required) |
| `list_dir` | Directory tree (ignores node_modules/.git) |
| `bash` | Execute shell commands (permission gated) |
| `web_fetch` | Fetch and clean HTML from any URL |
| `web_search` | DuckDuckGo search — no API key needed |

---

## ZENITH.md — Project Instructions

Create a `ZENITH.md` in any project directory to give Zenith permanent context:

```bash
cd ~/my-project
zenith
# Then type:
/init
```

This creates a starter `ZENITH.md`. Edit it to describe your stack, commands, conventions, and files Zenith should know about. It's injected into the system prompt every session — parent directories are also scanned (up to 4 levels).

---

## Memory System

Zenith builds up project knowledge across sessions:

```
~/.zenith/
├── config.json
└── projects/
    └── my-project/
        ├── KAIROS.log           ← Proactive agent log
        ├── memory/
        │   ├── MEMORY.md        ← Layer 1: Always-loaded index (max 200 lines)
        │   ├── user_prefs.md    ← Layer 2: Topic files (loaded on demand)
        │   └── project_ctx.md
        └── sessions/
            └── session_*.jsonl  ← Layer 3: Full logs (grep-searched)
```

Run `/dream` to consolidate memories, merge contradictions, and prune stale entries.

---

## KAIROS — Proactive Mode

Based on the leaked Claude Code daemon. When idle for 3+ minutes, KAIROS can:

- 🌙 **dream** — consolidate memory in background
- 🔀 **git_status** — check for uncommitted changes
- 📋 **check_todos** — scan for TODO/FIXME in source
- 📦 **check_deps** — detect outdated npm packages

Enable with `/kairos start`. Results appear as non-intrusive notifications.

---

## Permission System

| Level | Behaviour |
|---|---|
| `allow` | Always execute (file reads, web, search) |
| `ask` | Prompt before executing (file writes, bash) |
| `deny` | Never execute (system wipes, fork bombs, raw disk writes) |
| `session` | Approved once, allowed for rest of session |

---

## Configuration

`~/.zenith/config.json`:

```json
{
  "model": "qwen2.5-coder:14b-instruct-q4_K_M",
  "ollamaBaseUrl": "http://localhost:11434/v1",
  "maxTokens": 4096,
  "temperature": 0.7,
  "memoryMaxLines": 200,
  "sessionLogging": true,
  "maxToolIterations": 25,
  "contextWindowMessages": 30,
  "permissions": {
    "bash": "ask",
    "fileWrite": "ask",
    "fileRead": "allow",
    "webFetch": "allow"
  }
}
```

---

## File Count

| File | Purpose |
|---|---|
| `src/index.ts` | Main CLI loop, all /commands |
| `src/queryEngine.ts` | Agentic loop (think → tool → repeat) |
| `src/systemPrompt.ts` | System prompt builder |
| `src/dream.ts` | Memory consolidation (autoDream) |
| `src/kairos.ts` | Proactive background daemon |
| `src/zenithMd.ts` | ZENITH.md loader (like CLAUDE.md) |
| `src/config.ts` | Config load/save/paths |
| `src/types.ts` | All TypeScript types |
| `src/memory/memoryManager.ts` | 3-layer memory system |
| `src/memory/sessionLogger.ts` | JSONL session recorder |
| `src/permissions/permissionEngine.ts` | 4-tier permissions + 23 bash rules |
| `src/tools/registry.ts` | Tool definitions + dispatcher |
| `src/tools/implementations.ts` | read/write/edit/list/bash/fetch |
| `src/tools/webSearch.ts` | DuckDuckGo search (no API key) |
| `src/ui/renderer.ts` | All ANSI output, spinner, icons |
| `bin/zenith.js` | Global entry point |
| `install.sh` | One-command installer |

---

*Architecture credit: Anthropic (via the Claude Code leak, March 31 2026)*
