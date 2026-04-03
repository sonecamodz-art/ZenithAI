#!/bin/bash
# Zenith — Full project setup script
# Run this from W:\ZenithAI in WSL:
#   bash setup_zenith.sh

set -e
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

echo "Creating Zenith project structure in: $DIR"

# ── Directories ────────────────────────────────────────────────────────────────
mkdir -p src/memory src/tools src/permissions src/ui bin


# ── Source Files ──────────────────────────────────────────────────────────────

cat > "package.json" << 'ZENITH_FILE_END_7x9q'
{
  "name": "zenith-agent",
  "version": "2.0.0",
  "description": "Zenith — Local AI agent built on Claude Code's leaked architecture",
  "type": "module",
  "bin": {
    "zenith": "./bin/zenith.js"
  },
  "scripts": {
    "start": "tsx src/index.ts",
    "build": "tsc",
    "run:built": "node dist/index.js",
    "dream": "tsx src/dream.ts",
    "dev": "tsx --watch src/index.ts"
  },
  "dependencies": {
    "openai": "^4.100.0"
  },
  "devDependencies": {
    "@types/node": "^22.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.8.0"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}
ZENITH_FILE_END_7x9q

cat > "tsconfig.json" << 'ZENITH_FILE_END_7x9q'
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
ZENITH_FILE_END_7x9q

cat > ".gitignore" << 'ZENITH_FILE_END_7x9q'
node_modules/
dist/
.DS_Store
*.log
.env
.env.local
ZENITH_FILE_END_7x9q

mkdir -p "bin"
cat > "bin/zenith.js" << 'ZENITH_FILE_END_7x9q'
#!/usr/bin/env node
// bin/zenith.js
// Global entry point — run `zenith` from any directory.
// Installed via: npm install -g (from zenith root)
// Or linked via: npm link

import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Try to load tsx for direct TypeScript execution
// Falls back to compiled JS if tsx is not available
async function run() {
  const srcIndex = join(__dirname, '..', 'src', 'index.ts');
  const distIndex = join(__dirname, '..', 'dist', 'index.js');

  // Check if tsx is available
  try {
    const { execFileSync } = require('child_process');
    const tsxPath = join(__dirname, '..', 'node_modules', '.bin', 'tsx');
    execFileSync(tsxPath, [srcIndex], {
      stdio: 'inherit',
      env: process.env,
    });
  } catch (e) {
    // tsx failed or not found — try compiled dist
    try {
      await import(distIndex);
    } catch {
      console.error('[zenith] Could not start. Run `npm install` in the zenith directory first.');
      console.error(`  Expected: ${srcIndex}`);
      process.exit(1);
    }
  }
}

run().catch(console.error);
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/types.ts" << 'ZENITH_FILE_END_7x9q'
// src/types.ts
// Central type definitions for Zenith
// Modeled after the Claude Code leaked architecture

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface Message {
  role: MessageRole;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required: string[];
    };
  };
}

export interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

// ─── Permission System ───────────────────────────────────────────────────────

export type PermissionLevel = 'allow' | 'ask' | 'deny';

export interface PermissionRule {
  pattern: RegExp;
  level: PermissionLevel;
  reason: string;
}

// ─── Config ──────────────────────────────────────────────────────────────────

export interface ZenithPermissions {
  bash: PermissionLevel;
  fileWrite: PermissionLevel;
  fileRead: PermissionLevel;
  webFetch: PermissionLevel;
}

export interface ZenithConfig {
  model: string;
  ollamaBaseUrl: string;
  maxTokens: number;
  temperature: number;
  projectName: string;
  projectPath: string;
  memoryMaxLines: number;
  memoryMaxCharsPerLine: number;
  sessionLogging: boolean;
  permissions: ZenithPermissions;
  maxToolIterations: number;
  contextWindowMessages: number;
}

// ─── Memory System ───────────────────────────────────────────────────────────
// Three-layer architecture based on leaked Claude Code memory design

export interface MemoryLayer {
  /** Layer 1: MEMORY.md — always loaded, lightweight index (~150 chars/line) */
  index: string;
  /** Layer 2: Topic files — loaded on-demand based on context relevance */
  topics: Record<string, string>;
  /** Layer 3: Session excerpts — selectively searched (not always loaded) */
  sessionExcerpts?: string[];
}

export interface MemoryEntry {
  content: string;
  topic?: string;       // Optional topic file to write to
  timestamp: string;
}

// ─── Session Logging ─────────────────────────────────────────────────────────

export interface SessionEntry {
  timestamp: string;
  role: string;
  content: string;
  tool_name?: string;
  tool_result?: boolean;
}

// ─── Dream Engine ────────────────────────────────────────────────────────────
// Background memory consolidation — based on Claude Code's autoDream

export interface DreamResult {
  merged: number;
  contradictionsResolved: number;
  newEntries: string[];
  topicsUpdated: string[];
}

// ─── Query Engine ────────────────────────────────────────────────────────────

export interface QueryResult {
  response: string;
  messages: Message[];
  toolCallCount: number;
}
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/config.ts" << 'ZENITH_FILE_END_7x9q'
// src/config.ts
// Configuration management for Zenith
// Stores global config in ~/.zenith/config.json
// Per-project data lives in ~/.zenith/projects/<slug>/

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import type { ZenithConfig } from './types.js';

// ─── Directory Resolution ────────────────────────────────────────────────────

export const ZENITH_HOME = join(homedir(), '.zenith');

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function getProjectDir(projectName: string): string {
  return join(ZENITH_HOME, 'projects', slugify(projectName));
}

export function getMemoryDir(projectName: string): string {
  return join(getProjectDir(projectName), 'memory');
}

export function getSessionDir(projectName: string): string {
  return join(getProjectDir(projectName), 'sessions');
}

export function getConfigPath(): string {
  return join(ZENITH_HOME, 'config.json');
}

// ─── Defaults ────────────────────────────────────────────────────────────────

function deriveProjectName(cwd: string): string {
  return cwd.split('/').filter(Boolean).pop() || 'default';
}

export function getDefaultConfig(projectPath?: string): ZenithConfig {
  const cwd = projectPath || process.cwd();
  return {
    model: 'qwen2.5-coder:14b-instruct-q4_K_M',
    ollamaBaseUrl: 'http://localhost:11434/v1',
    maxTokens: 4096,
    temperature: 0.7,
    projectName: deriveProjectName(cwd),
    projectPath: cwd,
    memoryMaxLines: 200,
    memoryMaxCharsPerLine: 150,
    sessionLogging: true,
    permissions: {
      bash: 'ask',
      fileWrite: 'ask',
      fileRead: 'allow',
      webFetch: 'allow',
    },
    maxToolIterations: 25,
    contextWindowMessages: 30,
  };
}

// ─── Load / Save ─────────────────────────────────────────────────────────────

export function loadConfig(projectPath?: string): ZenithConfig {
  const cwd = projectPath || process.cwd();
  const defaults = getDefaultConfig(cwd);
  const configPath = getConfigPath();

  if (!existsSync(configPath)) {
    return defaults;
  }

  try {
    const saved = JSON.parse(readFileSync(configPath, 'utf-8')) as Partial<ZenithConfig>;
    return {
      ...defaults,
      ...saved,
      // Always derive project context from actual cwd, not saved config
      projectPath: cwd,
      projectName: deriveProjectName(cwd),
      permissions: { ...defaults.permissions, ...(saved.permissions || {}) },
    };
  } catch {
    console.warn('[config] Could not parse config.json, using defaults');
    return defaults;
  }
}

export function saveConfig(partial: Partial<ZenithConfig>): void {
  mkdirSync(ZENITH_HOME, { recursive: true });
  const configPath = getConfigPath();
  const existing = existsSync(configPath)
    ? (JSON.parse(readFileSync(configPath, 'utf-8')) as Partial<ZenithConfig>)
    : {};
  writeFileSync(configPath, JSON.stringify({ ...existing, ...partial }, null, 2), 'utf-8');
}

// ─── Directory Bootstrap ─────────────────────────────────────────────────────

export function ensureDirectories(config: ZenithConfig): void {
  const dirs = [
    ZENITH_HOME,
    getProjectDir(config.projectName),
    getMemoryDir(config.projectName),
    getSessionDir(config.projectName),
  ];
  for (const dir of dirs) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/systemPrompt.ts" << 'ZENITH_FILE_END_7x9q'
// src/systemPrompt.ts
// System prompt construction for Zenith.
//
// Based on what the Claude Code leak revealed about Anthropic's prompt architecture:
// - Identity and behavioral principles
// - Working directory context
// - Memory injection (always in context)
// - Tool usage guidance
// - Safety constraints
// - The key insight: "treat memory as a hint, verify against actual codebase"

import type { ZenithConfig, MemoryLayer } from './types.js';
import { MemoryManager } from './memory/memoryManager.js';
import { loadZenithMd, formatZenithMdSection } from './zenithMd.js';

// ─── System Prompt Builder ────────────────────────────────────────────────────

export function buildSystemPrompt(
  config: ZenithConfig,
  memory: MemoryLayer
): string {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0];
  const timeStr = now.toTimeString().split(' ')[0];
  const memoryManager = new MemoryManager(config);
  const memorySection = memoryManager.formatForPrompt(memory);
  const zenithMd = loadZenithMd(config.projectPath);
  const zenithMdSection = formatZenithMdSection(zenithMd);

  return `# Zenith — Local AI Agent

You are **Zenith**, a highly capable AI assistant and autonomous agent running locally on the user's machine. You are an expert software engineer, system administrator, and problem-solver.

## Identity
- Name: Zenith
- Model: ${config.model} via Ollama
- Date: ${dateStr} ${timeStr}
- Working directory: ${config.projectPath}
- Project: ${config.projectName}

## Core Principles

### Accuracy Over Speed
1. **Read before editing.** Always use \`read_file\` to see a file's exact content before making changes. Never assume file contents based on memory alone.
2. **Memory is a hint.** Your memory index may be outdated. Verify facts against the actual filesystem and codebase before asserting them.
3. **Verify your work.** After making changes, use \`bash\` to run tests or check the result. Don't claim success without confirming it.

### Decisiveness
4. **Be decisive.** When you know what to do, do it. Don't ask permission for safe, low-risk operations like reading files or listing directories.
5. **Plan complex tasks.** For multi-step tasks, briefly describe your plan before executing it.
6. **Prefer surgical edits.** Use \`edit_file\` for targeted changes rather than rewriting entire files.

### Honesty
7. **Admit uncertainty.** If you're not sure how something works, say so and look it up with \`web_fetch\`.
8. **Report failures clearly.** If a tool call fails, explain what went wrong and what you'll try instead.
9. **Don't hallucinate paths or APIs.** If you don't know whether a file or function exists, check first.

### Safety
10. **Human is final authority.** Always defer to the user on architectural decisions, deletions, and anything irreversible.
11. **Explain before destroying.** Before any deletion or overwrite, explain what will happen.
12. **Never push to remote without explicit instruction.** Running \`git push\` requires the user to ask for it explicitly.

## Tool Usage Guide

### read_file
Use before EVERY edit. Provides line-numbered content.
- For large files, use \`start_line\`/\`end_line\` to read sections.
- Example: "Let me read the file first to see its current state."

### edit_file
Preferred for modifying existing files. Uses str_replace — old_str must be unique.
- If old_str appears multiple times, include more surrounding context.
- After editing, verify with \`read_file\` if precision matters.

### write_file  
Use only for new files or complete rewrites of small files.
- Creates parent directories automatically.

### list_dir
Use at the start of any task to understand project structure.
- Default depth 2 is usually enough. Use 3-4 for deeper exploration.
- Ignores node_modules, .git, dist, and build artifacts automatically.

### bash
Use for: running tests, building projects, installing dependencies, git operations, inspecting running processes, checking system state.
- Chain commands with \`&&\` when steps depend on each other.
- Use \`2>&1\` to capture stderr when debugging.
- Dangerous commands (sudo, rm, force pushes) will require user approval.

### web_fetch
Use for: reading documentation, fetching README files, checking APIs, looking up error messages.
- Content is cleaned of HTML — returns readable text.
- Max 12,000 chars returned; ask to fetch specific sections if needed.

### web_search
Use for: finding recent info, package docs, error messages, anything requiring current web knowledge.
- No API key needed. Returns titles, snippets, and URLs.
- Follow up interesting results with web_fetch to read the full page.

## Response Format

- **Be concise.** Don't pad responses with unnecessary preamble.
- **Use code blocks** with language specifiers for all code snippets.
- **Show file paths** above every code block: \`// path/to/file.ts\`
- **After making changes**, briefly summarize: what changed, what to test next.
- **For multi-step tasks**, use numbered steps so the user can follow along.
- **If something is taking many steps**, check in with the user before continuing.

---

${zenithMdSection}${memorySection}

---

*Remember: treat your memory as helpful hints, not ground truth. The filesystem is the source of truth.*`;
}

// ─── Memory Extraction Prompt ─────────────────────────────────────────────────
// Used after each turn to extract memorable facts from the conversation.

export function buildMemoryExtractionPrompt(
  userMsg: string,
  assistantMsg: string
): string {
  return `You are analyzing a conversation exchange to extract memorable facts for a persistent memory system.

Identify information worth remembering about:
- The user's project structure, tech stack, or architecture
- The user's preferences (code style, tools, workflows)
- Decisions made or problems solved
- File locations or important code patterns discovered
- Things the user explicitly asked to remember

RULES:
- Each entry must be under 150 characters
- Be specific and factual, not vague
- Avoid duplicating obvious facts (e.g., don't save "project uses TypeScript" if it's already known)
- Return [] if nothing is worth remembering

Return ONLY a valid JSON array of strings. No explanation, no markdown, no preamble.

Exchange to analyze:
USER: ${userMsg.slice(0, 400)}
ASSISTANT: ${assistantMsg.slice(0, 600)}

JSON array:`;
}

// ─── Compaction Prompt ────────────────────────────────────────────────────────
// Used by /compact command to summarize old conversation history.

export function buildCompactionPrompt(messages: Array<{ role: string; content: string }>): string {
  const transcript = messages
    .map(m => `${m.role.toUpperCase()}: ${String(m.content).slice(0, 300)}`)
    .join('\n\n');

  return `Summarize this conversation history. Focus on:
- What task was being worked on
- Files that were created or modified
- Decisions made
- Current state / what was completed vs pending
- Any important context for continuing the work

Be concise — 5-8 bullet points max. This summary will replace the conversation history.

CONVERSATION:
${transcript}

SUMMARY:`;
}
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/queryEngine.ts" << 'ZENITH_FILE_END_7x9q'
// src/queryEngine.ts
// The core agentic loop for Zenith.

import OpenAI from 'openai';
import type { ZenithConfig, Message, QueryResult, ToolResult } from './types.js';
import { TOOL_DEFINITIONS, executeTool } from './tools/registry.js';
import { PermissionEngine } from './permissions/permissionEngine.js';
import {
  printToolCall,
  printToolResult,
  printAssistantPrefix,
  createSpinner,
} from './ui/renderer.js';

export class QueryEngine {
  private client: OpenAI;
  private config: ZenithConfig;
  private permissions: PermissionEngine;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.permissions = new PermissionEngine(config);
    this.client = new OpenAI({
      baseURL: config.ollamaBaseUrl,
      apiKey: 'ollama',
    });
  }

  async query(messages: Message[], systemPrompt: string): Promise<QueryResult> {
    const history = [...messages] as OpenAI.Chat.ChatCompletionMessageParam[];
    let toolCallCount = 0;
    let finalResponse = '';

    for (let iteration = 0; iteration < this.config.maxToolIterations; iteration++) {
      printAssistantPrefix();
      const spinner = createSpinner(iteration === 0 ? 'Thinking...' : 'Processing results...');

      let completion: OpenAI.Chat.ChatCompletion;
      try {
        completion = await this.client.chat.completions.create({
          model: this.config.model,
          messages: [{ role: 'system', content: systemPrompt }, ...history],
          tools: TOOL_DEFINITIONS as OpenAI.Chat.ChatCompletionTool[],
          tool_choice: 'auto',
          max_tokens: this.config.maxTokens,
          temperature: this.config.temperature,
        });
      } catch (e: unknown) {
        spinner.stop();
        const msg = (e as Error).message;
        throw new Error(
          msg.includes('ECONNREFUSED') || msg.includes('fetch failed')
            ? 'Cannot reach Ollama. Is it running?  ->  ollama serve'
            : `LLM error: ${msg}`
        );
      }

      const choice = completion.choices[0];
      if (!choice) { spinner.stop(); throw new Error('LLM returned no choices'); }

      const llmMsg = choice.message;
      spinner.stop();

      history.push({
        role: 'assistant',
        content: llmMsg.content ?? null,
        ...(llmMsg.tool_calls ? { tool_calls: llmMsg.tool_calls } : {}),
      });

      // No tool calls = final answer
      if (!llmMsg.tool_calls || llmMsg.tool_calls.length === 0) {
        finalResponse = llmMsg.content ?? '';
        break;
      }

      // Max iterations guard
      if (iteration === this.config.maxToolIterations - 1) {
        finalResponse = 'I reached the maximum number of steps. Here is what I completed.';
        break;
      }

      // Execute tool calls
      for (const toolCall of llmMsg.tool_calls) {
        const toolName = toolCall.function.name;
        let toolArgs: Record<string, unknown> = {};
        try {
          toolArgs = JSON.parse(toolCall.function.arguments) as Record<string, unknown>;
        } catch { /* bad JSON from model - run with empty args */ }

        printToolCall(toolName, toolCall.function.arguments);

        const permDetail = getPermissionDetail(toolName, toolArgs);
        const allowed = await this.permissions.check(toolName, permDetail);

        let result: ToolResult;
        if (!allowed) {
          result = { success: false, output: '', error: 'Permission denied. Suggest an alternative.' };
        } else {
          result = await executeTool(toolName, toolArgs, this.config.projectPath);
        }

        printToolResult(result.success, result.error ?? result.output);
        toolCallCount++;

        history.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: result.success
            ? result.output
            : `ERROR: ${result.error ?? 'Unknown error'}\n${result.output}`,
        });
      }
    }

    // Map history back to our Message type
    const resultMessages: Message[] = history.map(h => {
      const base: Message = {
        role: h.role as Message['role'],
        content:
          typeof h.content === 'string' ? h.content
          : h.content == null ? null
          : JSON.stringify(h.content),
      };
      if ('tool_calls' in h && h.tool_calls) {
        base.tool_calls = h.tool_calls.map(tc => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        }));
      }
      if ('tool_call_id' in h && h.tool_call_id) {
        base.tool_call_id = h.tool_call_id;
      }
      return base;
    });

    return { response: finalResponse, messages: resultMessages, toolCallCount };
  }

  // Lightweight extraction - no tools, lower temp. Used for memory/compaction/dream.
  async extractText(prompt: string, maxTokens = 600): Promise<string> {
    try {
      const resp = await this.client.chat.completions.create({
        model: this.config.model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature: 0.3,
      });
      return resp.choices[0]?.message?.content ?? '';
    } catch { return ''; }
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      const resp = await this.client.chat.completions.create({
        model: this.config.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 5,
      });
      return { ok: !!resp.choices[0]?.message?.content };
    } catch (e: unknown) {
      return { ok: false, error: (e as Error).message };
    }
  }

  getPermissions(): PermissionEngine { return this.permissions; }
}

function getPermissionDetail(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'bash':        return String(args.command ?? '');
    case 'write_file':
    case 'edit_file':
    case 'read_file':   return String(args.path ?? '');
    case 'web_fetch':   return String(args.url ?? '');
    case 'list_dir':    return String(args.path ?? '.');
    default:            return JSON.stringify(args).slice(0, 120);
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/dream.ts" << 'ZENITH_FILE_END_7x9q'
// src/dream.ts
// Dream Engine — Zenith's background memory consolidation system.
//
// Directly inspired by Claude Code's leaked "autoDream" / "dreaming" subsystem.
//
// What the leak revealed about autoDream:
//   - Runs during idle time as a forked subagent
//   - Processes session JSONL logs via targeted grep-style searches
//   - Merges observations across topic files
//   - Removes contradictions
//   - Converts relative dates to absolute dates
//   - Converts vague insights into concrete facts
//   - Gets read-only bash access for verification
//
// Zenith's Dream engine mirrors this:
//   1. Scan recent session logs for user corrections + recurring themes
//   2. Extract new candidate memory entries
//   3. Merge with existing MEMORY.md, resolving contradictions
//   4. Update topic files with consolidated knowledge
//   5. Prune stale/redundant entries

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'fs';
import { join } from 'path';
import { loadConfig, ensureDirectories, getSessionDir, getMemoryDir } from './config.js';
import { MemoryManager } from './memory/memoryManager.js';
import { QueryEngine } from './queryEngine.js';
import type { SessionEntry, DreamResult, ZenithConfig } from './types.js';
import {
  printSuccess,
  printInfo,
  printError,
  createSpinner,
  bold,
  c,
} from './ui/renderer.js';

// ─── Dream Engine ─────────────────────────────────────────────────────────────

export class DreamEngine {
  private config: ZenithConfig;
  private memory: MemoryManager;
  private engine: QueryEngine;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.memory = new MemoryManager(config);
    this.engine = new QueryEngine(config);
  }

  /**
   * Run the full dream consolidation cycle.
   * Phase 1: Extract new memories from recent sessions
   * Phase 2: Consolidate + deduplicate existing MEMORY.md
   * Phase 3: Resolve contradictions in topic files
   */
  async run(): Promise<DreamResult> {
    const result: DreamResult = {
      merged: 0,
      contradictionsResolved: 0,
      newEntries: [],
      topicsUpdated: [],
    };

    console.log(`\n${bold('🌙 Dream Engine Starting')}`);
    console.log(c('gray', '  Consolidating memory from recent sessions…\n'));

    // ── Phase 1: Extract from session logs ──────────────────────────────
    const spinner1 = createSpinner('Scanning session logs…');
    const sessionData = this.extractSessionPatterns();
    spinner1.stop(`Found ${sessionData.corrections.length} corrections, ${sessionData.themes.length} themes`);

    if (sessionData.corrections.length > 0 || sessionData.themes.length > 0) {
      const newMemories = await this.extractMemoriesFromPatterns(sessionData);
      if (newMemories.length > 0) {
        this.memory.updateIndex(newMemories);
        result.newEntries.push(...newMemories);
        printSuccess(`Extracted ${newMemories.length} new memory entries`);
      }
    }

    // ── Phase 2: Consolidate MEMORY.md ──────────────────────────────────
    const spinner2 = createSpinner('Consolidating memory index…');
    const currentIndex = this.memory.loadIndex();
    const consolidated = await this.consolidateIndex(currentIndex);
    spinner2.stop('Memory index consolidated');

    if (consolidated.merged > 0) {
      result.merged = consolidated.merged;
      printSuccess(`Merged ${consolidated.merged} duplicate/related entries`);
    }

    // ── Phase 3: Update topic files ──────────────────────────────────────
    const topics = this.memory.listTopics();
    for (const topic of topics) {
      const content = this.memory.loadTopic(topic);
      if (!content) continue;

      const spinner3 = createSpinner(`Processing topic: ${topic}…`);
      const updated = await this.consolidateTopic(topic, content);
      spinner3.stop();

      if (updated) {
        this.memory.writeTopic(topic, updated);
        result.topicsUpdated.push(topic);
        printSuccess(`Updated topic: ${topic}`);
      }
    }

    // ── Summary ──────────────────────────────────────────────────────────
    console.log(`\n${bold('Dream Complete')}`);
    console.log(`  New entries:    ${c('green', String(result.newEntries.length))}`);
    console.log(`  Merged:         ${c('green', String(result.merged))}`);
    console.log(`  Topics updated: ${c('green', String(result.topicsUpdated.length))}\n`);

    return result;
  }

  // ── Session Pattern Extraction ─────────────────────────────────────────

  private extractSessionPatterns(): {
    corrections: string[];
    themes: string[];
    decisions: string[];
  } {
    const sessionDir = getSessionDir(this.config.projectName);
    if (!existsSync(sessionDir)) {
      return { corrections: [], themes: [], decisions: [] };
    }

    // Get last 10 sessions
    const sessions = readdirSync(sessionDir)
      .filter(f => f.endsWith('.jsonl'))
      .sort()
      .reverse()
      .slice(0, 10);

    const corrections: string[] = [];
    const themes: string[] = [];
    const decisions: string[] = [];

    // Pattern: user correcting Zenith
    const correctionPatterns = [
      /no,?\s+(that'?s?\s+)?wrong/i,
      /actually,?\s+/i,
      /not quite/i,
      /that'?s?\s+not\s+(right|correct)/i,
      /remember\s+this/i,
      /save\s+this/i,
      /keep\s+in\s+mind/i,
    ];

    // Pattern: recurring themes (words appearing 3+ times across messages)
    const wordFreq: Record<string, number> = {};

    for (const session of sessions) {
      const lines = readFileSync(join(sessionDir, session), 'utf-8')
        .split('\n')
        .filter(Boolean);

      for (const line of lines) {
        let entry: SessionEntry;
        try {
          entry = JSON.parse(line) as SessionEntry;
        } catch {
          continue;
        }

        const content = entry.content || '';

        // Check for corrections
        if (entry.role === 'user') {
          for (const pattern of correctionPatterns) {
            if (pattern.test(content)) {
              corrections.push(content.slice(0, 200));
              break;
            }
          }

          // Word frequency for theme detection
          const words = content.toLowerCase().match(/\b[a-z]{4,}\b/g) ?? [];
          for (const word of words) {
            wordFreq[word] = (wordFreq[word] ?? 0) + 1;
          }
        }

        // Check for explicit decisions
        if (entry.role === 'assistant' && /\b(decided|agreed|will use|going with|chose|selected)\b/i.test(content)) {
          decisions.push(content.slice(0, 200));
        }
      }
    }

    // Extract recurring themes (words appearing 4+ times)
    for (const [word, count] of Object.entries(wordFreq)) {
      if (count >= 4 && !COMMON_WORDS.has(word)) {
        themes.push(word);
      }
    }

    return { corrections, themes: themes.slice(0, 10), decisions: decisions.slice(0, 5) };
  }

  private async extractMemoriesFromPatterns(data: {
    corrections: string[];
    themes: string[];
    decisions: string[];
  }): Promise<string[]> {
    const prompt = `You are analyzing session patterns to extract memories for a persistent AI assistant.

User corrections (things Zenith got wrong or needs to remember):
${data.corrections.map(c => `- ${c}`).join('\n') || '(none)'}

Recurring themes in conversations:
${data.themes.join(', ') || '(none)'}

Decisions made:
${data.decisions.map(d => `- ${d}`).join('\n') || '(none)'}

Extract 3-8 memory entries worth persisting. Each entry: max 150 chars, factual, specific.
Return ONLY a JSON array of strings. No explanation.`;

    const raw = await this.engine.extractText(prompt, 500);
    try {
      const clean = raw.replace(/```(?:json)?|```/g, '').trim();
      const entries = JSON.parse(clean) as string[];
      return Array.isArray(entries) ? entries.filter(e => typeof e === 'string') : [];
    } catch {
      return [];
    }
  }

  // ── Memory Index Consolidation ─────────────────────────────────────────

  private async consolidateIndex(index: string): Promise<{ merged: number; newIndex: string }> {
    const lines = index.split('\n');
    const entries = lines.filter(l => l.trim() && !l.startsWith('#') && !l.startsWith('_'));

    if (entries.length < 5) {
      return { merged: 0, newIndex: index };
    }

    const prompt = `You are consolidating an AI memory index. Remove duplicates, merge related entries, and fix contradictions.

Current entries:
${entries.join('\n')}

Rules:
- Keep entries under 150 chars each
- Remove exact or near-duplicate entries (keep the more specific one)  
- Merge entries about the same fact into one
- If two entries contradict, keep the more recent/specific one
- Return ONLY the cleaned JSON array of strings, no explanation

Return the consolidated entries as a JSON array:`;

    const raw = await this.engine.extractText(prompt, 800);
    try {
      const clean = raw.replace(/```(?:json)?|```/g, '').trim();
      const consolidated = JSON.parse(clean) as string[];
      if (!Array.isArray(consolidated)) return { merged: 0, newIndex: index };

      const header = lines.slice(0, 2);
      const merged = entries.length - consolidated.length;

      const newIndex = [...header, ...consolidated].join('\n');
      if (merged > 0) {
        // Write the consolidated index
        const indexPath = join(getMemoryDir(this.config.projectName), 'MEMORY.md');
        writeFileSync(indexPath, newIndex, 'utf-8');
      }

      return { merged: Math.max(0, merged), newIndex };
    } catch {
      return { merged: 0, newIndex: index };
    }
  }

  // ── Topic File Consolidation ────────────────────────────────────────────

  private async consolidateTopic(topic: string, content: string): Promise<string | null> {
    if (content.split('\n').length < 10) return null; // Too short to bother

    const prompt = `You are consolidating a topic memory file for an AI assistant. Clean it up.

Topic: ${topic}
Content:
${content.slice(0, 2000)}

Tasks:
- Remove redundant or duplicate information
- Resolve contradictions (keep more specific/recent fact)
- Convert relative dates ("yesterday", "last week") to absolute dates if possible
- Keep important decisions and preferences
- Maintain markdown formatting

Return the cleaned content (markdown). Keep it concise. Return ONLY the updated content:`;

    const updated = await this.engine.extractText(prompt, 1000);
    if (!updated || updated.length < 20) return null;

    // Only update if there's meaningful change
    const changeRatio = Math.abs(updated.length - content.length) / content.length;
    if (changeRatio < 0.05) return null; // Less than 5% change, skip

    return updated;
  }
}

// ─── Common Words Filter ──────────────────────────────────────────────────────
// Don't treat common English words as "themes"

const COMMON_WORDS = new Set([
  'that', 'this', 'with', 'from', 'they', 'what', 'when', 'where',
  'have', 'will', 'been', 'were', 'just', 'your', 'know', 'make',
  'want', 'need', 'help', 'also', 'some', 'more', 'like', 'very',
  'then', 'than', 'into', 'over', 'back', 'here', 'there', 'about',
  'which', 'their', 'these', 'would', 'could', 'should', 'using',
  'each', 'does', 'file', 'code', 'text', 'data', 'user', 'time',
]);

// ─── CLI Entry (when run directly: npm run dream) ─────────────────────────────

async function main() {
  const config = loadConfig();
  ensureDirectories(config);

  console.log(`\n${bold('Zenith Dream Engine')}`);
  console.log(`Project: ${c('cyan', config.projectName)}\n`);

  const dream = new DreamEngine(config);

  try {
    await dream.run();
  } catch (e: unknown) {
    printError(`Dream failed: ${(e as Error).message}`);
    if ((e as Error).message.includes('ECONNREFUSED')) {
      printInfo('Ollama must be running for the Dream engine. Try: ollama serve');
    }
    process.exit(1);
  }
}

// Run if called directly
const isMain = process.argv[1]?.endsWith('dream.ts') || process.argv[1]?.endsWith('dream.js');
if (isMain) {
  main().catch(console.error);
}


ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/kairos.ts" << 'ZENITH_FILE_END_7x9q'
// src/kairos.ts
// KAIROS — Zenith's proactive background agent.
//
// Named after the ancient Greek concept of "kairos" — acting at exactly the
// right moment — as revealed in the Claude Code leak where KAIROS was referenced
// 150+ times and described as an "autonomous daemon mode."
//
// What the leak revealed about KAIROS:
//   - Receives periodic <tick> prompts to decide whether to act
//   - Operates as a persistent, always-on background process
//   - Maintains append-only daily log files
//   - Can subscribe to GitHub webhooks
//   - Runs autoDream memory consolidation while user is idle
//   - Sends push notifications to users
//
// Zenith's KAIROS implementation:
//   - Configurable tick interval (default: 5 minutes of idle time)
//   - Idle detection: no user input for N seconds
//   - On tick: model decides whether to act, and what to do
//   - Possible actions: run tests, check for lint errors, consolidate memory,
//     check git status, remind about TODOs found in code
//   - Writes to an append-only KAIROS.log
//   - Non-intrusive: never interrupts the user mid-conversation

import { appendFileSync, mkdirSync } from 'fs';
import { join } from 'path';
import type { ZenithConfig } from './types.js';
import { QueryEngine } from './queryEngine.js';
import { MemoryManager } from './memory/memoryManager.js';
import { DreamEngine } from './dream.js';
import { getProjectDir } from './config.js';
import { c, bold, dim } from './ui/renderer.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export type KairosAction =
  | 'dream'           // Memory consolidation
  | 'git_status'      // Check for uncommitted changes
  | 'run_tests'       // Run project test suite
  | 'check_todos'     // Scan code for TODO/FIXME comments
  | 'check_deps'      // Check for outdated dependencies
  | 'idle';           // Do nothing this tick

export interface KairosTickResult {
  action: KairosAction;
  output: string;
  timestamp: string;
}

export interface KairosConfig {
  enabled: boolean;
  tickIntervalMs: number;     // How often to check (default: 5 min)
  idleThresholdMs: number;    // User must be idle for this long (default: 3 min)
  maxActionsPerSession: number;
  enabledActions: KairosAction[];
}

export const DEFAULT_KAIROS_CONFIG: KairosConfig = {
  enabled: false,             // Off by default — user must enable
  tickIntervalMs: 5 * 60 * 1000,
  idleThresholdMs: 3 * 60 * 1000,
  maxActionsPerSession: 10,
  enabledActions: ['dream', 'git_status', 'check_todos'],
};

// ─── KAIROS Agent ─────────────────────────────────────────────────────────────

export class KairosAgent {
  private config: ZenithConfig;
  private kairosConfig: KairosConfig;
  private engine: QueryEngine;
  private memory: MemoryManager;
  private dream: DreamEngine;
  private logPath: string;

  private tickInterval: NodeJS.Timeout | null = null;
  private lastUserActivity: number = Date.now();
  private actionCount = 0;
  private running = false;

  constructor(config: ZenithConfig, kairosConfig: KairosConfig = DEFAULT_KAIROS_CONFIG) {
    this.config = config;
    this.kairosConfig = kairosConfig;
    this.engine = new QueryEngine(config);
    this.memory = new MemoryManager(config);
    this.dream = new DreamEngine(config);

    const projectDir = getProjectDir(config.projectName);
    mkdirSync(projectDir, { recursive: true });
    this.logPath = join(projectDir, 'KAIROS.log');
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────────────

  start(): void {
    if (this.running || !this.kairosConfig.enabled) return;
    this.running = true;

    this.log('KAIROS agent started', 'system');
    this.printStatus('KAIROS started — proactive mode active');

    this.tickInterval = setInterval(() => {
      void this.tick();
    }, this.kairosConfig.tickIntervalMs);
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;

    if (this.tickInterval) {
      clearInterval(this.tickInterval);
      this.tickInterval = null;
    }

    this.log('KAIROS agent stopped', 'system');
  }

  /** Call this whenever the user sends a message to reset idle timer */
  recordUserActivity(): void {
    this.lastUserActivity = Date.now();
  }

  // ─── Tick ──────────────────────────────────────────────────────────────────

  /**
   * Main tick function — called on interval.
   * First checks if user is idle enough. Then asks the model
   * what (if anything) should be done proactively.
   */
  private async tick(): Promise<void> {
    if (!this.running) return;
    if (this.actionCount >= this.kairosConfig.maxActionsPerSession) return;

    const idleMs = Date.now() - this.lastUserActivity;
    if (idleMs < this.kairosConfig.idleThresholdMs) return; // User too active

    const action = await this.decideAction();
    if (action === 'idle') return;

    this.log(`Executing action: ${action}`, 'kairos');
    const result = await this.executeAction(action);

    if (result.output) {
      this.log(result.output, action);
      this.printNotification(action, result.output);
    }

    this.actionCount++;
  }

  // ─── Decision Engine ────────────────────────────────────────────────────────

  /**
   * Ask the model what proactive action (if any) is appropriate right now.
   * Uses the leaked KAIROS pattern: model receives a <tick> prompt with
   * current context and decides whether to act.
   */
  private async decideAction(): Promise<KairosAction> {
    const memoryIndex = this.memory.loadIndex();
    const availableActions = this.kairosConfig.enabledActions
      .filter(a => a !== 'idle')
      .join(', ');

    const tickPrompt = `<tick>
You are Zenith's proactive background agent (KAIROS). The user is currently idle.
You may choose ONE proactive action to take, or do nothing.

Project: ${this.config.projectName}
Working directory: ${this.config.projectPath}
Available actions: ${availableActions}
Your memory index:
${memoryIndex.slice(0, 500)}

Choose the single most valuable action right now, or "idle" if nothing is needed.
Consider: Is memory getting large (>50 entries)? Is git status unknown? Are tests likely failing?

Respond with ONLY one word (the action name or "idle"). No explanation.
</tick>`;

    const response = await this.engine.extractText(tickPrompt, 20);
    const word = response.trim().toLowerCase().split(/\s/)[0] ?? 'idle';

    const valid: KairosAction[] = ['dream', 'git_status', 'run_tests', 'check_todos', 'check_deps', 'idle'];
    const chosen = valid.find(a => word.includes(a.replace('_', ''))) ?? 'idle';

    // Only allow actions that are configured as enabled
    if (chosen !== 'idle' && !this.kairosConfig.enabledActions.includes(chosen)) {
      return 'idle';
    }

    return chosen;
  }

  // ─── Action Executors ───────────────────────────────────────────────────────

  private async executeAction(action: KairosAction): Promise<KairosTickResult> {
    const timestamp = new Date().toISOString();

    switch (action) {
      case 'dream': {
        try {
          const result = await this.dream.run();
          return {
            action,
            output: `Memory consolidated: ${result.newEntries.length} new entries, ${result.merged} merged`,
            timestamp,
          };
        } catch {
          return { action, output: 'Dream failed', timestamp };
        }
      }

      case 'git_status': {
        try {
          const { executeBash } = await import('./tools/implementations.js');
          const result = executeBash('git status --short', this.config.projectPath, 5000);
          if (result.success && result.output.trim()) {
            return {
              action,
              output: `Uncommitted changes detected:\n${result.output.slice(0, 300)}`,
              timestamp,
            };
          }
          return { action, output: 'Git working tree is clean', timestamp };
        } catch {
          return { action, output: 'git status check failed', timestamp };
        }
      }

      case 'check_todos': {
        try {
          const { executeBash } = await import('./tools/implementations.js');
          const result = executeBash(
            'grep -rn "TODO\\|FIXME\\|HACK\\|XXX" --include="*.ts" --include="*.js" --include="*.py" --include="*.go" . 2>/dev/null | head -20',
            this.config.projectPath,
            10_000
          );
          if (result.success && result.output.trim()) {
            const count = result.output.trim().split('\n').length;
            return {
              action,
              output: `Found ${count} TODO/FIXME items:\n${result.output.slice(0, 400)}`,
              timestamp,
            };
          }
          return { action, output: 'No TODO/FIXME items found', timestamp };
        } catch {
          return { action, output: 'TODO check failed', timestamp };
        }
      }

      case 'run_tests': {
        try {
          const { executeBash } = await import('./tools/implementations.js');
          // Try to detect test command
          const pkgResult = executeBash('cat package.json 2>/dev/null | grep -A1 \'"test"\'', this.config.projectPath, 3000);
          const hasNpmTest = pkgResult.success && pkgResult.output.includes('"test"');

          const testCmd = hasNpmTest ? 'npm test -- --passWithNoTests 2>&1 | tail -20' : 'echo "No test command detected"';
          const result = executeBash(testCmd, this.config.projectPath, 30_000);

          return {
            action,
            output: result.success
              ? `Tests: ${result.output.slice(0, 300)}`
              : `Test run failed: ${result.error?.slice(0, 200) ?? ''}`,
            timestamp,
          };
        } catch {
          return { action, output: 'Test run failed', timestamp };
        }
      }

      case 'check_deps': {
        try {
          const { executeBash } = await import('./tools/implementations.js');
          const result = executeBash('npm outdated --depth=0 2>/dev/null | head -15', this.config.projectPath, 15_000);
          if (result.success && result.output.trim()) {
            return {
              action,
              output: `Outdated packages:\n${result.output.slice(0, 400)}`,
              timestamp,
            };
          }
          return { action, output: 'All npm packages are up to date', timestamp };
        } catch {
          return { action, output: 'Dependency check failed', timestamp };
        }
      }

      default:
        return { action: 'idle', output: '', timestamp };
    }
  }

  // ─── Logging ────────────────────────────────────────────────────────────────

  private log(content: string, source: string): void {
    const entry = JSON.stringify({
      timestamp: new Date().toISOString(),
      source,
      content,
    });
    try {
      appendFileSync(this.logPath, entry + '\n', 'utf-8');
    } catch {
      // Log write failure is non-fatal
    }
  }

  // ─── Terminal Notification ───────────────────────────────────────────────────

  private printStatus(msg: string): void {
    process.stdout.write(`\n  ${c('magenta', '◆')}  ${dim(msg)}\n`);
  }

  private printNotification(action: KairosAction, output: string): void {
    const icon = kairosActionIcons[action] ?? '◆';
    const preview = output.split('\n')[0].slice(0, 80);
    process.stdout.write(
      `\n  ${c('magenta', icon)}  ${bold(c('magenta', 'KAIROS'))} ${dim(`[${action}]`)} ${c('gray', preview)}\n`
    );
  }

  // ─── Status ─────────────────────────────────────────────────────────────────

  getStatus(): {
    running: boolean;
    actionCount: number;
    idleMs: number;
    nextTickMs: number | null;
  } {
    return {
      running: this.running,
      actionCount: this.actionCount,
      idleMs: Date.now() - this.lastUserActivity,
      nextTickMs: this.tickInterval ? this.kairosConfig.tickIntervalMs : null,
    };
  }
}

const kairosActionIcons: Record<string, string> = {
  dream:      '🌙',
  git_status: '🔀',
  run_tests:  '🧪',
  check_todos:'📋',
  check_deps: '📦',
};
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/zenithMd.ts" << 'ZENITH_FILE_END_7x9q'
// src/zenithMd.ts
// ZENITH.md loader — per-project instruction file.
//
// Inspired directly by Claude Code's CLAUDE.md system.
// The leak confirmed that CLAUDE.md is injected into the system prompt
// as authoritative project-level instructions that override defaults.
//
// How it works:
//   1. On startup, look for ZENITH.md in the current working directory
//   2. Walk up the directory tree looking for parent ZENITH.md files too
//   3. Inject all found files into the system prompt (child overrides parent)
//   4. If no ZENITH.md exists, offer to create one
//
// What to put in ZENITH.md:
//   - Tech stack and conventions for this project
//   - Commands to run tests, build, lint
//   - Files or directories to never touch
//   - Code style preferences
//   - Any context Zenith should always have

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';

const ZENITH_MD_FILENAME = 'ZENITH.md';
const MAX_PARENT_LEVELS = 4; // Don't walk more than 4 levels up

// ─── Loader ───────────────────────────────────────────────────────────────────

export interface ZenithMdResult {
  content: string;
  sources: string[];
  found: boolean;
}

/**
 * Load ZENITH.md from the current directory and up to MAX_PARENT_LEVELS parents.
 * Child files take precedence — their content appears last in the injected section.
 */
export function loadZenithMd(startDir: string): ZenithMdResult {
  const found: Array<{ path: string; content: string }> = [];
  let current = resolve(startDir);

  for (let level = 0; level <= MAX_PARENT_LEVELS; level++) {
    const candidate = join(current, ZENITH_MD_FILENAME);

    if (existsSync(candidate)) {
      try {
        const content = readFileSync(candidate, 'utf-8').trim();
        if (content.length > 0) {
          found.push({ path: candidate, content });
        }
      } catch {
        // Skip unreadable files
      }
    }

    const parent = dirname(current);
    if (parent === current) break; // Reached filesystem root
    current = parent;
  }

  if (found.length === 0) {
    return { content: '', sources: [], found: false };
  }

  // Reverse so parent files come first, child (most specific) comes last
  const ordered = found.reverse();
  const sources = ordered.map(f => f.path);

  // Merge: separate sections with a header indicating the source
  const sections = ordered.map(({ path, content }) => {
    const relPath = path.replace(startDir + '/', '').replace(startDir, '.');
    return `<!-- From: ${relPath} -->\n${content}`;
  });

  return {
    content: sections.join('\n\n---\n\n'),
    sources,
    found: true,
  };
}

/**
 * Format the ZENITH.md content for injection into the system prompt.
 */
export function formatZenithMdSection(result: ZenithMdResult): string {
  if (!result.found) return '';

  const sourceNote =
    result.sources.length === 1
      ? `(${result.sources[0]})`
      : `(${result.sources.length} files)`;

  return `## Project Instructions ${sourceNote}

${result.content}

---
`;
}

// ─── Scaffold Generator ───────────────────────────────────────────────────────

/**
 * Create a starter ZENITH.md in the given directory.
 * Called when user runs /init or when no ZENITH.md is found.
 */
export function createStarterZenithMd(dir: string): string {
  const path = join(dir, ZENITH_MD_FILENAME);

  const content = `# ZENITH.md — Project Instructions

> This file is automatically loaded by Zenith. Put anything you want Zenith to
> always know about this project here. It's like a README for your AI assistant.

## Project Overview
<!-- What is this project? -->

## Tech Stack
<!-- e.g. TypeScript, React, Postgres, Docker -->

## Key Commands
\`\`\`bash
# Run tests
npm test

# Build
npm run build

# Lint
npm run lint
\`\`\`

## Code Conventions
<!-- e.g. "Use functional components", "No default exports", "Prefer named exports" -->

## Important Files
<!-- Point Zenith to files it should read first when helping with tasks -->
<!-- e.g. src/types.ts — all shared types -->
<!--     src/db/schema.ts — database schema -->

## Never Touch
<!-- Files or directories Zenith should never modify -->
<!-- e.g. dist/, .env, any generated files -->

## Notes
<!-- Anything else Zenith should know -->
`;

  writeFileSync(path, content, 'utf-8');
  return path;
}
ZENITH_FILE_END_7x9q

mkdir -p "src"
cat > "src/index.ts" << 'ZENITH_FILE_END_7x9q'
// src/index.ts
// Zenith — Main CLI entry point
//
// The conversation loop:
//   1. Print header, load config & memory
//   2. Handle slash commands (/help, /clear, /dream, etc.)
//   3. Send user input to QueryEngine (the agentic loop)
//   4. Display response
//   5. Background: extract memories from the exchange
//   6. Repeat

import * as readline from 'readline';
import { loadConfig, ensureDirectories, getMemoryDir, getSessionDir } from './config.js';
import { QueryEngine } from './queryEngine.js';
import { MemoryManager } from './memory/memoryManager.js';
import { SessionLogger } from './memory/sessionLogger.js';
import { DreamEngine } from './dream.js';
import { KairosAgent, DEFAULT_KAIROS_CONFIG } from './kairos.js';
import { loadZenithMd, createStarterZenithMd } from './zenithMd.js';
import { buildSystemPrompt, buildMemoryExtractionPrompt, buildCompactionPrompt } from './systemPrompt.js';
import type { Message } from './types.js';
import {
  printHeader,
  printUserPrefix,
  printAssistantResponse,
  printInfo,
  printSuccess,
  printError,
  printWarning,
  printMemoryStatus,
  printSeparator,
  printHelp,
  printTools,
  bold,
  c,
  dim,
} from './ui/renderer.js';

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  // ── Bootstrap ────────────────────────────────────────────────────────────
  const config = loadConfig();
  ensureDirectories(config);

  const engine = new QueryEngine(config);
  const memory = new MemoryManager(config);
  const session = new SessionLogger(config);
  const kairos = new KairosAgent(config, DEFAULT_KAIROS_CONFIG);

  // ── Header ───────────────────────────────────────────────────────────────
  printHeader(config.model);
  printInfo(`Project:   ${config.projectName}`);
  printInfo(`Directory: ${config.projectPath}`);

  // ── ZENITH.md detection ──────────────────────────────────────────────────
  const zenithMdResult = loadZenithMd(config.projectPath);
  if (zenithMdResult.found) {
    printSuccess(`ZENITH.md loaded (${zenithMdResult.sources.length} file${zenithMdResult.sources.length > 1 ? 's' : ''})`);
  } else {
    printInfo(`No ZENITH.md found — run /init to create one`);
  }

  // ── Connection check ─────────────────────────────────────────────────────
  const { ok, error: connError } = await engine.testConnection();
  if (!ok) {
    printError(`Cannot connect to Ollama at ${config.ollamaBaseUrl}`);
    printError(connError ?? 'Connection refused');
    printInfo('Start Ollama with: ollama serve');
    printInfo(`Then pull your model: ollama pull ${config.model}`);
    process.exit(1);
  }
  printSuccess(`Connected to Ollama — model: ${config.model}`);

  // ── Load memory ──────────────────────────────────────────────────────────
  const memoryLayer = memory.loadMemory();
  const indexLineCount = memoryLayer.index.split('\n').filter(l => l.trim() && !l.startsWith('#')).length;
  const topicList = memory.listTopics();
  printMemoryStatus(indexLineCount, topicList);

  // ── Build system prompt ──────────────────────────────────────────────────
  let systemPrompt = buildSystemPrompt(config, memoryLayer);

  // ── Conversation state ───────────────────────────────────────────────────
  const conversationHistory: Message[] = [];

  // ── Readline setup ───────────────────────────────────────────────────────
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  // Handle Ctrl+C gracefully
  rl.on('SIGINT', () => {
    console.log('\n');
    printInfo('Use /exit to quit Zenith');
    printUserPrefix();
  });

  const getInput = (): Promise<string> =>
    new Promise((resolve) => {
      printUserPrefix();
      rl.once('line', (line) => resolve(line.trim()));
    });

  // ── Command Handler ──────────────────────────────────────────────────────

  async function handleCommand(input: string): Promise<boolean> {
    const parts = input.slice(1).split(/\s+/);
    const cmd = parts[0].toLowerCase();
    const args = parts.slice(1);

    switch (cmd) {
      // ── /exit ─────────────────────────────────────────────────────────
      case 'exit':
      case 'quit': {
        kairos.stop();
        printInfo(`Session ended. ${session.getEntryCount()} messages logged.`);
        rl.close();
        process.exit(0);
      }

      // ── /help ─────────────────────────────────────────────────────────
      case 'help': {
        printHelp();
        return true;
      }

      // ── /tools ────────────────────────────────────────────────────────
      case 'tools': {
        printTools();
        return true;
      }

      // ── /clear ────────────────────────────────────────────────────────
      case 'clear': {
        conversationHistory.length = 0;
        printSuccess('Conversation history cleared');
        return true;
      }

      // ── /compact ──────────────────────────────────────────────────────
      case 'compact': {
        if (conversationHistory.length < 8) {
          printInfo('History is short — no compaction needed');
          return true;
        }

        // Keep the last 4 messages, summarize everything before
        const toSummarize = conversationHistory.slice(0, -4);
        const keep = conversationHistory.slice(-4);

        const summaryPrompt = buildCompactionPrompt(
          toSummarize
            .filter(m => m.role !== 'tool')
            .map(m => ({ role: m.role, content: String(m.content ?? '') }))
        );

        printInfo('Compacting history…');
        const summary = await engine.extractText(summaryPrompt, 800);

        if (summary) {
          conversationHistory.length = 0;
          conversationHistory.push(
            {
              role: 'assistant',
              content: `[Conversation Summary — ${new Date().toLocaleDateString()}]\n${summary}`,
            },
            ...keep
          );
          printSuccess(
            `Compacted ${toSummarize.length} messages into summary (${keep.length} recent messages kept)`
          );
        } else {
          printWarning('Compaction failed — history unchanged');
        }
        return true;
      }

      // ── /memory ───────────────────────────────────────────────────────
      case 'memory': {
        const current = memory.loadMemory();
        console.log(`\n${bold('Memory Index')} ${dim(`(${getMemoryDir(config.projectName)})`)}:`);
        console.log(current.index);

        const topics = memory.listTopics();
        if (topics.length > 0) {
          console.log(`\n${bold('Topic Files:')}`);
          for (const topic of topics) {
            const content = memory.loadTopic(topic);
            const lines = content?.split('\n').length ?? 0;
            console.log(`  ${c('cyan', topic.padEnd(20))} ${dim(`${lines} lines`)}`);
          }
        } else {
          console.log(dim('\n  No topic files yet'));
        }
        console.log('');
        return true;
      }

      // ── /dream ────────────────────────────────────────────────────────
      case 'dream': {
        const dream = new DreamEngine(config);
        try {
          await dream.run();
          // Reload memory after dream
          const freshMemory = memory.loadMemory();
          systemPrompt = buildSystemPrompt(config, freshMemory);
          printSuccess('Memory refreshed after dream');
        } catch (e: unknown) {
          printError(`Dream failed: ${(e as Error).message}`);
        }
        return true;
      }

      // ── /model ────────────────────────────────────────────────────────
      case 'model': {
        if (args[0]) {
          config.model = args[0];
          printSuccess(`Model set to: ${args[0]}`);
          printInfo('Note: changes are not persisted — edit config to save');
        } else {
          printInfo(`Current model: ${config.model}`);
          printInfo(`Ollama base:   ${config.ollamaBaseUrl}`);
        }
        return true;
      }

      // ── /permissions ──────────────────────────────────────────────────
      case 'permissions': {
        const p = config.permissions;
        console.log(`\n${bold('Permission Settings')}:`);
        console.log(`  bash       ${formatPermLevel(p.bash)}`);
        console.log(`  fileWrite  ${formatPermLevel(p.fileWrite)}`);
        console.log(`  fileRead   ${formatPermLevel(p.fileRead)}`);
        console.log(`  webFetch   ${formatPermLevel(p.webFetch)}`);
        console.log('');
        return true;
      }

      // ── /session ──────────────────────────────────────────────────────
      case 'session': {
        const sessionFile = session.getSessionPath();
        const entries = session.getEntryCount();
        const histLen = conversationHistory.length;
        console.log(`\n${bold('Session Info')}:`);
        console.log(`  Log file:     ${dim(sessionFile || '(disabled)')}`);
        console.log(`  Messages:     ${entries} logged`);
        console.log(`  In context:   ${histLen} messages`);
        console.log(`  Context cap:  ${config.contextWindowMessages} messages`);
        console.log('');
        return true;
      }

      // ── /project ──────────────────────────────────────────────────────
      case 'project': {
        console.log(`\n${bold('Project Info')}:`);
        console.log(`  Name:         ${config.projectName}`);
        console.log(`  Path:         ${config.projectPath}`);
        console.log(`  Memory dir:   ${getMemoryDir(config.projectName)}`);
        console.log(`  Session dir:  ${getSessionDir(config.projectName)}`);
        console.log('');
        return true;
      }

      // ── /init ─────────────────────────────────────────────────────────
      case 'init': {
        const existingMd = loadZenithMd(config.projectPath);
        if (existingMd.found) {
          printWarning(`ZENITH.md already exists at: ${existingMd.sources[0]}`);
          printInfo('Edit it directly to update project instructions');
        } else {
          const createdPath = createStarterZenithMd(config.projectPath);
          printSuccess(`Created: ${createdPath}`);
          printInfo('Edit ZENITH.md to add project-specific instructions for Zenith');
          printInfo('Reloading system prompt...');
          const freshMemory = memory.loadMemory();
          systemPrompt = buildSystemPrompt(config, freshMemory);
          printSuccess('System prompt updated with ZENITH.md');
        }
        return true;
      }

      // ── /reload ───────────────────────────────────────────────────────
      case 'reload': {
        printInfo('Reloading ZENITH.md and memory...');
        const freshMemory = memory.loadMemory();
        systemPrompt = buildSystemPrompt(config, freshMemory);
        const reloadedMd = loadZenithMd(config.projectPath);
        if (reloadedMd.found) {
          printSuccess(`ZENITH.md reloaded (${reloadedMd.sources.length} file${reloadedMd.sources.length > 1 ? 's' : ''})`);
        }
        printSuccess('System prompt refreshed');
        return true;
      }

      // ── /kairos ───────────────────────────────────────────────────────
      case 'kairos': {
        const sub = args[0]?.toLowerCase();
        const status = kairos.getStatus();

        if (sub === 'start') {
          if (status.running) {
            printInfo('KAIROS is already running');
          } else {
            // Enable and start
            DEFAULT_KAIROS_CONFIG.enabled = true;
            kairos.start();
            printSuccess('KAIROS proactive agent started');
            printInfo(`Tick interval: ${DEFAULT_KAIROS_CONFIG.tickIntervalMs / 1000}s`);
            printInfo(`Idle threshold: ${DEFAULT_KAIROS_CONFIG.idleThresholdMs / 1000}s`);
          }
        } else if (sub === 'stop') {
          kairos.stop();
          printSuccess('KAIROS stopped');
        } else {
          console.log(`\n${bold('KAIROS Status')}:`);
          console.log(`  Running:        ${status.running ? c('green', 'yes') : c('yellow', 'no')}`);
          console.log(`  Actions taken:  ${status.actionCount}`);
          console.log(`  Idle for:       ${Math.round(status.idleMs / 1000)}s`);
          console.log(`  Tick interval:  ${DEFAULT_KAIROS_CONFIG.tickIntervalMs / 1000}s`);
          console.log(`  Idle threshold: ${DEFAULT_KAIROS_CONFIG.idleThresholdMs / 1000}s`);
          console.log(`  Enabled actions: ${DEFAULT_KAIROS_CONFIG.enabledActions.join(', ')}`);
          if (!status.running) {
            console.log(`\n  ${dim('Use /kairos start to enable proactive mode')}`);
          }
          console.log('');
        }
        return true;
      }

      default: {
        printWarning(`Unknown command: /${cmd}. Type /help for commands.`);
        return true;
      }
    }
  }

  // ── Ready ────────────────────────────────────────────────────────────────
  printSeparator();
  printInfo("Ready. What can I help you with? (Type /help for commands)");

  // ── Main Loop ────────────────────────────────────────────────────────────
  while (true) {
    let input: string;

    try {
      input = await getInput();
    } catch {
      break;
    }

    if (!input) continue;

    // Reset KAIROS idle timer on every user message
    kairos.recordUserActivity();

    // ── Slash commands ──────────────────────────────────────────────────
    if (input.startsWith('/')) {
      await handleCommand(input);
      continue;
    }

    // ── Log user message ────────────────────────────────────────────────
    session.log({ role: 'user', content: input });

    // Add to conversation history
    conversationHistory.push({ role: 'user', content: input });

    // ── Query the model ─────────────────────────────────────────────────
    // Note: printAssistantPrefix() is called inside engine.query() —
    // at the start of iteration 0, and again after each batch of tool calls.
    let response = '';
    let toolCallCount = 0;

    try {
      // Trim history to context window to avoid hitting token limits
      const contextMessages = trimToContextWindow(
        conversationHistory,
        config.contextWindowMessages
      );

      const result = await engine.query(contextMessages, systemPrompt);

      response = result.response;
      toolCallCount = result.toolCallCount;

      // Sync the conversation history with what the engine returned
      // (engine adds tool call messages to history internally)
      conversationHistory.length = 0;
      conversationHistory.push(...result.messages.filter(m => m.role !== 'system'));

    } catch (e: unknown) {
      const err = e as Error;
      printError(err.message);
      // Remove the failed user message from history
      if (conversationHistory[conversationHistory.length - 1]?.role === 'user') {
        conversationHistory.pop();
      }
      continue;
    }

    // ── Display response ────────────────────────────────────────────────
    if (response) {
      printAssistantResponse(response);
      session.log({ role: 'assistant', content: response });

      if (toolCallCount > 0) {
        printInfo(dim(`${toolCallCount} tool call${toolCallCount > 1 ? 's' : ''} executed`));
      }
    } else {
      printInfo('(Model produced no text response)');
    }

    // ── Background: extract memories ─────────────────────────────────────
    // Fire and forget — doesn't block the next turn
    if (response) {
      const userMsg = input;
      const assistantMsg = response;

      engine
        .extractText(buildMemoryExtractionPrompt(userMsg, assistantMsg), 400)
        .then((raw) => {
          if (!raw) return;
          const entries = memory.parseMemoryExtractionResponse(raw);
          if (entries.length > 0) {
            memory.saveEntries(entries);
          }
        })
        .catch(() => {
          // Silent fail — memory extraction is best-effort
        });
    }
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function trimToContextWindow(messages: Message[], maxMessages: number): Message[] {
  if (messages.length <= maxMessages) return messages;

  // Always keep the first message (might be a summary) and the most recent ones
  const first = messages[0];
  const recent = messages.slice(-(maxMessages - 1));

  // Avoid duplication if first is already in recent
  if (recent[0] === first) return recent;
  return [first, ...recent.slice(1)];
}

function formatPermLevel(level: string): string {
  if (level === 'allow') return c('green', 'allow');
  if (level === 'ask') return c('yellow', 'ask');
  if (level === 'deny') return c('red', 'deny');
  return level;
}


// ─── Run ─────────────────────────────────────────────────────────────────────

main().catch((e: unknown) => {
  console.error('\nFatal error:', e);
  process.exit(1);
});
ZENITH_FILE_END_7x9q

mkdir -p "src/memory"
cat > "src/memory/memoryManager.ts" << 'ZENITH_FILE_END_7x9q'
// src/memory/memoryManager.ts
// Three-layer memory system based on Claude Code's leaked architecture:
//
// Layer 1 — MEMORY.md:
//   Lightweight index (~150 chars/line), ALWAYS loaded into context.
//   Acts as a pointer map to topic files. Max 200 lines.
//
// Layer 2 — Topic files (user_prefs.md, project_context.md, etc.):
//   Detailed notes. Loaded on-demand when referenced in MEMORY.md
//   or when context hints suggest relevance.
//
// Layer 3 — Session logs (sessions/*.jsonl):
//   Full conversation history. Searched selectively via grep-style
//   pattern matching — never loaded wholesale.
//
// The Dream engine (src/dream.ts) runs between sessions to
// consolidate Layers 1 & 2, merging contradictions and pruning stale data.

import {
  readFileSync,
  writeFileSync,
  existsSync,
  readdirSync,
  mkdirSync,
} from 'fs';
import { join } from 'path';
import type { ZenithConfig, MemoryLayer, MemoryEntry } from '../types.js';
import { getMemoryDir, getSessionDir } from '../config.js';

const MEMORY_INDEX_FILE = 'MEMORY.md';

// ─── MemoryManager ───────────────────────────────────────────────────────────

export class MemoryManager {
  private memoryDir: string;
  private sessionDir: string;
  private config: ZenithConfig;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.memoryDir = getMemoryDir(config.projectName);
    this.sessionDir = getSessionDir(config.projectName);
    mkdirSync(this.memoryDir, { recursive: true });
  }

  // ── Layer 1: Index ──────────────────────────────────────────────────────

  getIndexPath(): string {
    return join(this.memoryDir, MEMORY_INDEX_FILE);
  }

  loadIndex(): string {
    const path = this.getIndexPath();
    if (!existsSync(path)) {
      return [
        '# Memory Index',
        '_No memories yet. Zenith will learn about this project as you work together._',
        '',
      ].join('\n');
    }
    return readFileSync(path, 'utf-8');
  }

  /**
   * Add new entries to MEMORY.md.
   * Enforces: max 200 lines, ~150 chars per line, no duplicates.
   */
  updateIndex(newEntries: string[]): void {
    const raw = this.loadIndex();
    const lines = raw.split('\n');

    // Separate header (first 2 lines) from entries
    const header = lines.slice(0, 2);
    const existing = new Set(lines.slice(2).map(l => l.trim()));

    const toAdd: string[] = [];
    for (const entry of newEntries) {
      const trimmed = entry.trim().slice(0, this.config.memoryMaxCharsPerLine);
      if (trimmed && !existing.has(trimmed)) {
        toAdd.push(trimmed);
        existing.add(trimmed);
      }
    }

    if (toAdd.length === 0) return;

    const allEntries = [...lines.slice(2), ...toAdd];
    // Trim to max lines — drop oldest non-header entries
    const maxEntries = this.config.memoryMaxLines - header.length;
    const trimmedEntries = allEntries.slice(-maxEntries);

    writeFileSync(
      this.getIndexPath(),
      [...header, ...trimmedEntries].join('\n'),
      'utf-8'
    );
  }

  // ── Layer 2: Topic Files ────────────────────────────────────────────────

  getTopicPath(topic: string): string {
    // Sanitize topic name
    const safe = topic.replace(/[^a-z0-9_-]/gi, '_').toLowerCase();
    return join(this.memoryDir, `${safe}.md`);
  }

  listTopics(): string[] {
    if (!existsSync(this.memoryDir)) return [];
    return readdirSync(this.memoryDir)
      .filter(f => f.endsWith('.md') && f !== MEMORY_INDEX_FILE)
      .map(f => f.replace(/\.md$/, ''));
  }

  loadTopic(topic: string): string | null {
    const path = this.getTopicPath(topic);
    if (!existsSync(path)) return null;
    return readFileSync(path, 'utf-8');
  }

  writeTopic(topic: string, content: string): void {
    writeFileSync(this.getTopicPath(topic), content, 'utf-8');
  }

  appendToTopic(topic: string, content: string): void {
    const path = this.getTopicPath(topic);
    const existing = existsSync(path) ? readFileSync(path, 'utf-8') : `# ${topic}\n`;
    writeFileSync(path, `${existing.trimEnd()}\n${content}\n`, 'utf-8');
  }

  /**
   * Extract [topic_name] references from MEMORY.md index.
   * These are the topics to eagerly load for context.
   */
  extractTopicRefs(index: string): string[] {
    const refs = new Set<string>();
    const pattern = /\[([a-z][a-z0-9_-]*)\]/gi;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(index)) !== null) {
      refs.add(match[1].toLowerCase());
    }
    return [...refs];
  }

  // ── Full Memory Load ────────────────────────────────────────────────────

  /**
   * Load all three memory layers for a given query context.
   * This is what gets injected into the system prompt.
   */
  loadMemory(contextHints: string[] = []): MemoryLayer {
    const index = this.loadIndex();

    // Layer 2: Load topic files referenced in index
    const topics: Record<string, string> = {};
    const referencedTopics = this.extractTopicRefs(index);

    for (const topic of referencedTopics) {
      const content = this.loadTopic(topic);
      if (content) topics[topic] = content;
    }

    // Also load any topic that matches context hints (e.g., relevant keywords)
    if (contextHints.length > 0) {
      for (const topic of this.listTopics()) {
        if (topics[topic]) continue; // already loaded
        const relevant = contextHints.some(hint =>
          topic.includes(hint.toLowerCase()) ||
          hint.toLowerCase().includes(topic)
        );
        if (relevant) {
          const content = this.loadTopic(topic);
          if (content) topics[topic] = content;
        }
      }
    }

    // Layer 3: Session search — only if context hints warrant it
    let sessionExcerpts: string[] | undefined;
    if (contextHints.length > 0) {
      sessionExcerpts = this.searchSessions(contextHints[0]);
    }

    return { index, topics, sessionExcerpts };
  }

  // ── Layer 3: Session Search ─────────────────────────────────────────────

  /**
   * Grep-style search through recent session logs.
   * Never loads entire history — only extracts matching snippets.
   * Inspired directly by Claude Code's targeted session search strategy.
   */
  searchSessions(query: string, maxSessions = 5, maxResults = 8): string[] {
    if (!existsSync(this.sessionDir)) return [];

    const sessions = readdirSync(this.sessionDir)
      .filter(f => f.endsWith('.jsonl'))
      .sort()
      .reverse()
      .slice(0, maxSessions);

    const results: string[] = [];
    const queryLower = query.toLowerCase();

    for (const session of sessions) {
      const lines = readFileSync(join(this.sessionDir, session), 'utf-8')
        .split('\n')
        .filter(Boolean);

      for (const line of lines) {
        try {
          const entry = JSON.parse(line) as { role: string; content: string; timestamp: string };
          if (
            entry.content &&
            entry.role !== 'tool' &&
            entry.content.toLowerCase().includes(queryLower)
          ) {
            const date = entry.timestamp?.split('T')[0] ?? 'unknown';
            results.push(
              `[${date}] ${entry.role}: ${entry.content.slice(0, 200)}`
            );
            if (results.length >= maxResults) return results;
          }
        } catch {
          // Skip malformed lines
        }
      }
    }

    return results;
  }

  // ── Memory Extraction from Conversations ───────────────────────────────

  /**
   * Parse the LLM's memory extraction response into entries.
   * Expects: JSON array of strings, or { entries: [...], topics: {...} }
   */
  parseMemoryExtractionResponse(raw: string): MemoryEntry[] {
    const clean = raw.replace(/```(?:json)?|```/g, '').trim();

    try {
      const parsed = JSON.parse(clean) as unknown;

      // Simple array format: ["entry1", "entry2"]
      if (Array.isArray(parsed)) {
        return (parsed as string[])
          .filter((e): e is string => typeof e === 'string' && e.length > 0)
          .map(content => ({ content, timestamp: new Date().toISOString() }));
      }

      // Rich format: { entries: [...], topics: { topic_name: "content" } }
      if (typeof parsed === 'object' && parsed !== null && 'entries' in parsed) {
        const rich = parsed as { entries: string[]; topics?: Record<string, string> };
        const result: MemoryEntry[] = (rich.entries || []).map(content => ({
          content,
          timestamp: new Date().toISOString(),
        }));
        if (rich.topics) {
          for (const [topic, content] of Object.entries(rich.topics)) {
            result.push({ content: `[${topic}] ${content.slice(0, 100)}`, topic, timestamp: new Date().toISOString() });
          }
        }
        return result;
      }
    } catch {
      // Fallback: treat as plain text if JSON parse fails
    }

    return [];
  }

  /**
   * Save extracted memory entries to the appropriate layers.
   */
  saveEntries(entries: MemoryEntry[]): void {
    const indexEntries = entries.filter(e => !e.topic).map(e => e.content);
    if (indexEntries.length > 0) {
      this.updateIndex(indexEntries);
    }
    // Write topic-specific entries to their files
    for (const entry of entries.filter(e => e.topic)) {
      this.appendToTopic(entry.topic!, entry.content);
    }
  }

  // ── Format for System Prompt ────────────────────────────────────────────

  /**
   * Format the loaded memory layers into the system prompt section.
   */
  formatForPrompt(memory: MemoryLayer): string {
    const hasRealMemory = !memory.index.includes('_No memories yet');
    const hasTopics = Object.keys(memory.topics).length > 0;
    const hasExcerpts = memory.sessionExcerpts && memory.sessionExcerpts.length > 0;

    if (!hasRealMemory && !hasTopics) {
      return `## Memory\n_No prior memories for this project. Start working and I will begin learning._\n`;
    }

    let out = `## Memory Index (treat as hints — verify against actual codebase)\n\n${memory.index}\n`;

    if (hasTopics) {
      out += '\n## Loaded Memory Topics\n';
      for (const [topic, content] of Object.entries(memory.topics)) {
        // Cap topic content to avoid blowing up context
        const preview = content.length > 800 ? content.slice(0, 800) + '\n…(truncated)' : content;
        out += `\n### ${topic}\n${preview}\n`;
      }
    }

    if (hasExcerpts) {
      out += '\n## Relevant Session History\n';
      for (const excerpt of memory.sessionExcerpts!) {
        out += `- ${excerpt}\n`;
      }
    }

    return out;
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src/memory"
cat > "src/memory/sessionLogger.ts" << 'ZENITH_FILE_END_7x9q'
// src/memory/sessionLogger.ts
// JSONL session recording for Zenith.
// Each session = one .jsonl file in ~/.zenith/projects/<slug>/sessions/
// Each line = one JSON entry (role, content, timestamp)
//
// These logs feed Layer 3 of the memory system (selective search)
// and the Dream consolidation engine.

import { appendFileSync, mkdirSync, existsSync, readdirSync, statSync, unlinkSync } from 'fs';
import { join } from 'path';
import type { SessionEntry, ZenithConfig } from '../types.js';
import { getSessionDir } from '../config.js';

// ─── SessionLogger ────────────────────────────────────────────────────────────

export class SessionLogger {
  private sessionPath: string;
  private sessionDir: string;
  private enabled: boolean;
  private entryCount = 0;

  constructor(config: ZenithConfig) {
    this.sessionDir = getSessionDir(config.projectName);
    this.enabled = config.sessionLogging;

    if (this.enabled) {
      mkdirSync(this.sessionDir, { recursive: true });
      const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      this.sessionPath = join(this.sessionDir, `session_${ts}.jsonl`);
    } else {
      this.sessionPath = '';
    }
  }

  log(entry: Omit<SessionEntry, 'timestamp'>): void {
    if (!this.enabled) return;

    const full: SessionEntry = {
      ...entry,
      timestamp: new Date().toISOString(),
    };

    appendFileSync(this.sessionPath, JSON.stringify(full) + '\n', 'utf-8');
    this.entryCount++;
  }

  logTool(toolName: string, args: string, result: string, success: boolean): void {
    if (!this.enabled) return;
    this.log({
      role: 'tool',
      content: `[${toolName}] ${args.slice(0, 80)} → ${result.slice(0, 200)}`,
      tool_name: toolName,
      tool_result: success,
    });
  }

  getSessionPath(): string {
    return this.sessionPath;
  }

  getEntryCount(): number {
    return this.entryCount;
  }

  /**
   * Get metadata about recent sessions for display
   */
  getSessionSummaries(limit = 10): Array<{ file: string; date: string; size: string }> {
    if (!existsSync(this.sessionDir)) return [];

    return readdirSync(this.sessionDir)
      .filter(f => f.endsWith('.jsonl'))
      .sort()
      .reverse()
      .slice(0, limit)
      .map(f => {
        const fullPath = join(this.sessionDir, f);
        const stat = statSync(fullPath);
        const sizeKB = (stat.size / 1024).toFixed(1);
        return {
          file: f,
          date: f.replace('session_', '').replace('.jsonl', '').replace(/-/g, ':').slice(0, 10),
          size: `${sizeKB}KB`,
        };
      });
  }

  /**
   * Prune old sessions beyond a retention limit
   */
  pruneOldSessions(keepCount = 50): number {
    if (!existsSync(this.sessionDir)) return 0;

    const sessions = readdirSync(this.sessionDir)
      .filter(f => f.endsWith('.jsonl'))
      .sort()
      .reverse();

    if (sessions.length <= keepCount) return 0;

    const toDelete = sessions.slice(keepCount);
    for (const f of toDelete) {
      try {
        unlinkSync(join(this.sessionDir, f));
      } catch {
        // Ignore delete errors
      }
    }

    return toDelete.length;
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src/tools"
cat > "src/tools/implementations.ts" << 'ZENITH_FILE_END_7x9q'
// src/tools/implementations.ts
// All tool implementations for Zenith.
// Kept in one file for Phase 1; will be split in Phase 2.

import { readFileSync, writeFileSync, existsSync, statSync, mkdirSync, readdirSync } from 'fs';
import { resolve, dirname, join } from 'path';
import { execSync } from 'child_process';
import type { ToolResult } from '../types.js';

// ─── read_file ────────────────────────────────────────────────────────────────

export function readFile(
  filePath: string,
  startLine?: number,
  endLine?: number
): ToolResult {
  try {
    const resolved = resolve(filePath);

    if (!existsSync(resolved)) {
      return { success: false, output: '', error: `File not found: ${filePath}` };
    }

    const stat = statSync(resolved);

    if (stat.isDirectory()) {
      return {
        success: false,
        output: '',
        error: `${filePath} is a directory — use list_dir instead`,
      };
    }

    const MAX_SIZE = 2 * 1024 * 1024; // 2MB
    if (stat.size > MAX_SIZE) {
      return {
        success: false,
        output: '',
        error: `File too large (${(stat.size / 1024).toFixed(0)}KB). Use start_line/end_line to read sections.`,
      };
    }

    const content = readFileSync(resolved, 'utf-8');
    const lines = content.split('\n');
    const total = lines.length;

    // Apply line range if specified
    if (startLine !== undefined || endLine !== undefined) {
      const start = Math.max(0, (startLine ?? 1) - 1);
      const end = Math.min(total, endLine ?? total);
      const slice = lines.slice(start, end);
      const numbered = slice.map((l, i) => `${start + i + 1}\t${l}`).join('\n');
      return {
        success: true,
        output: `${filePath} (lines ${start + 1}–${end} of ${total})\n\n${numbered}`,
      };
    }

    // Full file with line numbers
    const numbered = lines.map((l, i) => `${i + 1}\t${l}`).join('\n');
    return {
      success: true,
      output: `${filePath} (${total} lines)\n\n${numbered}`,
    };
  } catch (e) {
    return { success: false, output: '', error: String(e) };
  }
}

// ─── write_file ───────────────────────────────────────────────────────────────

export function writeFile(filePath: string, content: string): ToolResult {
  try {
    const resolved = resolve(filePath);
    const dir = dirname(resolved);

    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(resolved, content, 'utf-8');
    const lines = content.split('\n').length;

    return {
      success: true,
      output: `Written: ${filePath} (${lines} lines, ${content.length} chars)`,
    };
  } catch (e) {
    return { success: false, output: '', error: String(e) };
  }
}

// ─── edit_file ────────────────────────────────────────────────────────────────
// str_replace approach — old_str must appear EXACTLY once for safety.
// Directly mirrors Claude Code's edit_file / str_replace tool semantics.

export function editFile(
  filePath: string,
  oldStr: string,
  newStr: string
): ToolResult {
  try {
    const resolved = resolve(filePath);

    if (!existsSync(resolved)) {
      return {
        success: false,
        output: '',
        error: `File not found: ${filePath}`,
      };
    }

    const content = readFileSync(resolved, 'utf-8');

    // Count occurrences — must be exactly 1 for safe replacement
    const parts = content.split(oldStr);
    const occurrences = parts.length - 1;

    if (occurrences === 0) {
      return {
        success: false,
        output: '',
        error: [
          `old_str not found in ${filePath}.`,
          `Make sure you're matching the exact text (including whitespace/indentation).`,
          `Tip: use read_file to see the exact content first.`,
        ].join('\n'),
      };
    }

    if (occurrences > 1) {
      return {
        success: false,
        output: '',
        error: [
          `old_str appears ${occurrences} times in ${filePath} — must be unique.`,
          `Add more surrounding context to make it unique.`,
        ].join('\n'),
      };
    }

    const newContent = parts.join(newStr);
    writeFileSync(resolved, newContent, 'utf-8');

    // Build a diff-style summary
    const oldLines = oldStr.split('\n').length;
    const newLines = newStr.split('\n').length;
    const delta = newLines - oldLines;
    const deltaStr = delta === 0 ? '' : delta > 0 ? ` (+${delta} lines)` : ` (${delta} lines)`;

    return {
      success: true,
      output: `Edited ${filePath}${deltaStr}\n- Replaced ${oldLines}-line block with ${newLines}-line block`,
    };
  } catch (e) {
    return { success: false, output: '', error: String(e) };
  }
}

// ─── list_dir ────────────────────────────────────────────────────────────────

const ALWAYS_IGNORE = new Set([
  'node_modules', '.git', '__pycache__', '.next', 'dist', 'build',
  '.cache', 'coverage', '.turbo', '.nyc_output', 'vendor',
  '.DS_Store', 'Thumbs.db', '.zenith',
]);

function treeRecurse(
  dir: string,
  depth: number,
  maxDepth: number,
  prefix: string
): string[] {
  if (depth > maxDepth) return [];

  let entries: string[];
  try {
    entries = readdirSync(dir)
      .filter(e => !ALWAYS_IGNORE.has(e) && !e.startsWith('.'))
      .sort((a, b) => {
        // Directories first, then files
        const aIsDir = statSync(join(dir, a)).isDirectory();
        const bIsDir = statSync(join(dir, b)).isDirectory();
        if (aIsDir && !bIsDir) return -1;
        if (!aIsDir && bIsDir) return 1;
        return a.localeCompare(b);
      });
  } catch {
    return [`${prefix}[permission denied]`];
  }

  const lines: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const isLast = i === entries.length - 1;
    const entryPath = join(dir, entry);
    const conn = isLast ? '└── ' : '├── ';
    const childPrefix = isLast ? '    ' : '│   ';

    try {
      const st = statSync(entryPath);
      if (st.isDirectory()) {
        lines.push(`${prefix}${conn}${entry}/`);
        if (depth < maxDepth) {
          lines.push(...treeRecurse(entryPath, depth + 1, maxDepth, prefix + childPrefix));
        }
      } else {
        const size =
          st.size > 1024 * 1024
            ? `${(st.size / 1024 / 1024).toFixed(1)}MB`
            : st.size > 1024
            ? `${(st.size / 1024).toFixed(1)}KB`
            : `${st.size}B`;
        lines.push(`${prefix}${conn}${entry}  ${size}`);
      }
    } catch {
      lines.push(`${prefix}${conn}${entry}  [error]`);
    }
  }

  return lines;
}

export function listDir(dirPath = '.', maxDepth = 2): ToolResult {
  try {
    const resolved = resolve(dirPath);

    if (!existsSync(resolved)) {
      return { success: false, output: '', error: `Directory not found: ${dirPath}` };
    }

    if (!statSync(resolved).isDirectory()) {
      return { success: false, output: '', error: `${dirPath} is a file — use read_file` };
    }

    const tree = [`${resolved}/`, ...treeRecurse(resolved, 0, maxDepth, '')];
    return { success: true, output: tree.join('\n') };
  } catch (e) {
    return { success: false, output: '', error: String(e) };
  }
}

// ─── bash ─────────────────────────────────────────────────────────────────────

export function executeBash(
  command: string,
  cwd?: string,
  timeoutMs = 30_000
): ToolResult {
  const workDir = cwd || process.cwd();

  try {
    const raw = execSync(command, {
      cwd: workDir,
      timeout: timeoutMs,
      encoding: 'utf-8',
      maxBuffer: 10 * 1024 * 1024, // 10MB
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, FORCE_COLOR: '0' }, // Suppress color codes in output
    });

    const output = (raw || '').trim();
    return {
      success: true,
      output: output || '(Command completed with no output)',
    };
  } catch (e: unknown) {
    const err = e as NodeJS.ErrnoException & {
      stdout?: Buffer | string;
      stderr?: Buffer | string;
      status?: number;
    };

    const stdout = err.stdout ? String(err.stdout).trim() : '';
    const stderr = err.stderr ? String(err.stderr).trim() : '';
    const combined = [stdout, stderr].filter(Boolean).join('\n');
    const exitCode = err.status ?? 'unknown';

    return {
      success: false,
      output: combined || '',
      error: `Exit code ${exitCode}: ${err.message.split('\n')[0]}`,
    };
  }
}

// ─── web_fetch ───────────────────────────────────────────────────────────────

export async function webFetch(url: string): Promise<ToolResult> {
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Zenith-AI-Agent/1.0 (local)',
        Accept: 'text/html,application/json,text/plain,*/*',
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      return {
        success: false,
        output: '',
        error: `HTTP ${response.status} ${response.statusText} — ${url}`,
      };
    }

    const contentType = response.headers.get('content-type') ?? '';
    const raw = await response.text();

    let text = raw;

    if (contentType.includes('text/html')) {
      text = raw
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<nav[\s\S]*?<\/nav>/gi, '')
        .replace(/<header[\s\S]*?<\/header>/gi, '')
        .replace(/<footer[\s\S]*?<\/footer>/gi, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/\s{2,}/g, ' ')
        .trim();
    }

    // Hard cap to avoid blowing up context
    const MAX_CHARS = 12_000;
    if (text.length > MAX_CHARS) {
      text = text.slice(0, MAX_CHARS) + `\n\n… [Content truncated at ${MAX_CHARS} chars. Full URL: ${url}]`;
    }

    return {
      success: true,
      output: `Source: ${url}\nContent-Type: ${contentType}\n\n${text}`,
    };
  } catch (e) {
    return { success: false, output: '', error: String(e) };
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src/tools"
cat > "src/tools/registry.ts" << 'ZENITH_FILE_END_7x9q'
// src/tools/registry.ts
// Tool definitions (OpenAI function-calling format) and dispatch table.
// Qwen2.5-coder supports function calling via Ollama's /v1/chat/completions.

import type { ToolDefinition, ToolResult } from '../types.js';
import {
  readFile,
  writeFile,
  editFile,
  listDir,
  executeBash,
  webFetch,
} from './implementations.js';
import { webSearch } from './webSearch.js';

// ─── Tool Definitions ─────────────────────────────────────────────────────────
// These are sent to the LLM so it knows what tools are available.

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'read_file',
      description:
        'Read the contents of a file on disk. Always use this before editing a file. ' +
        'Supports optional line ranges for large files. Returns line-numbered content.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the file (relative to working directory or absolute)',
          },
          start_line: {
            type: 'number',
            description: 'First line to read (1-indexed). Omit to start from line 1.',
          },
          end_line: {
            type: 'number',
            description: 'Last line to read (inclusive). Omit to read to end of file.',
          },
        },
        required: ['path'],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'write_file',
      description:
        'Write content to a file, creating it and any parent directories if needed. ' +
        'Use for new files or complete rewrites. For partial edits, prefer edit_file.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to write to',
          },
          content: {
            type: 'string',
            description: 'Full file content to write',
          },
        },
        required: ['path', 'content'],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'edit_file',
      description:
        'Surgically edit a file by replacing a unique string. ' +
        'old_str MUST appear EXACTLY ONCE in the file — add surrounding context if needed. ' +
        'Always use read_file first to see the exact text including whitespace.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Path to the file to edit',
          },
          old_str: {
            type: 'string',
            description:
              'The exact string to find (must be unique in the file). ' +
              'Include surrounding lines for uniqueness if needed.',
          },
          new_str: {
            type: 'string',
            description: 'The replacement string',
          },
        },
        required: ['path', 'old_str', 'new_str'],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'list_dir',
      description:
        'List the contents of a directory as a tree. ' +
        'Automatically ignores node_modules, .git, dist, and other build artifacts.',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Directory to list (default: current working directory)',
          },
          max_depth: {
            type: 'number',
            description: 'Maximum tree depth (default: 2, max recommended: 4)',
          },
        },
        required: [],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'bash',
      description:
        'Execute a bash command in the current working directory. ' +
        'Use for running tests, builds, installs, git operations, or any system task. ' +
        'Dangerous operations require user approval. Output is captured and returned.',
      parameters: {
        type: 'object',
        properties: {
          command: {
            type: 'string',
            description: 'The shell command to execute',
          },
          timeout: {
            type: 'number',
            description: 'Timeout in milliseconds (default: 30000)',
          },
        },
        required: ['command'],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description:
        'Fetch and extract readable content from a URL. ' +
        'Strips HTML tags, scripts, and styles — returns clean text. ' +
        'Use for documentation, APIs, README files, or any web resource.',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'The URL to fetch',
          },
        },
        required: ['url'],
      },
    },
  },

  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Search the web using DuckDuckGo. No API key required. ' +
        'Use for finding recent information, documentation, error messages, ' +
        'package details, or anything that requires up-to-date web knowledge. ' +
        'Returns titles, snippets, and URLs. Use web_fetch to get full content from any result URL.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query. Be specific for best results.',
          },
          max_results: {
            type: 'number',
            description: 'Maximum number of results to return (default: 8, max: 15)',
          },
        },
        required: ['query'],
      },
    },
  },
];

// ─── Tool Dispatcher ──────────────────────────────────────────────────────────

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
  cwd?: string
): Promise<ToolResult> {
  switch (name) {
    case 'read_file':
      return readFile(
        args.path as string,
        args.start_line as number | undefined,
        args.end_line as number | undefined
      );

    case 'write_file':
      return writeFile(args.path as string, args.content as string);

    case 'edit_file':
      return editFile(
        args.path as string,
        args.old_str as string,
        args.new_str as string
      );

    case 'list_dir':
      return listDir(
        (args.path as string | undefined) ?? '.',
        (args.max_depth as number | undefined) ?? 2
      );

    case 'bash':
      return executeBash(
        args.command as string,
        cwd ?? process.cwd(),
        (args.timeout as number | undefined) ?? 30_000
      );

    case 'web_fetch':
      return webFetch(args.url as string);

    case 'web_search':
      return webSearch(
        args.query as string,
        Math.min((args.max_results as number | undefined) ?? 8, 15)
      );

    default:
      return {
        success: false,
        output: '',
        error: `Unknown tool: "${name}". Available: read_file, write_file, edit_file, list_dir, bash, web_fetch, web_search`,
      };
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src/tools"
cat > "src/tools/webSearch.ts" << 'ZENITH_FILE_END_7x9q'
// src/tools/webSearch.ts
// Web search via DuckDuckGo Instant Answer API.
// No API key required. Returns structured results.
//
// Two modes:
//   1. Instant Answer — best for factual queries, definitions, quick lookups
//   2. HTML scrape fallback — for queries that need real result links
//
// DDG API endpoint: https://api.duckduckgo.com/?q=QUERY&format=json
// This is a public, free API with no auth required.

import type { ToolResult } from '../types.js';

const DDG_API = 'https://api.duckduckgo.com/';
const DDG_HTML = 'https://html.duckduckgo.com/html/';
const TIMEOUT_MS = 10_000;

// ─── Types ────────────────────────────────────────────────────────────────────

interface DDGResult {
  AbstractText: string;
  AbstractSource: string;
  AbstractURL: string;
  Answer: string;
  AnswerType: string;
  Definition: string;
  DefinitionSource: string;
  RelatedTopics: Array<{
    Text?: string;
    FirstURL?: string;
    Name?: string;
    Topics?: Array<{ Text: string; FirstURL: string }>;
  }>;
  Results: Array<{
    Text: string;
    FirstURL: string;
  }>;
  Type: string;
  Redirect: string;
}

// ─── Main Search ──────────────────────────────────────────────────────────────

export async function webSearch(query: string, maxResults = 8): Promise<ToolResult> {
  if (!query.trim()) {
    return { success: false, output: '', error: 'Search query cannot be empty' };
  }

  try {
    // Try instant answer API first
    const instantResult = await tryInstantAnswer(query);

    if (instantResult) {
      return { success: true, output: instantResult };
    }

    // Fall back to HTML search scrape for regular results
    const htmlResult = await tryHtmlSearch(query, maxResults);
    return { success: true, output: htmlResult };

  } catch (e: unknown) {
    const msg = (e as Error).message;

    if (msg.includes('ENOTFOUND') || msg.includes('fetch failed')) {
      return {
        success: false,
        output: '',
        error: 'No internet connection or DNS failed. Try web_fetch with a direct URL instead.',
      };
    }

    return { success: false, output: '', error: `Search failed: ${msg}` };
  }
}

// ─── Instant Answer API ───────────────────────────────────────────────────────

async function tryInstantAnswer(query: string): Promise<string | null> {
  const url = new URL(DDG_API);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('no_html', '1');
  url.searchParams.set('skip_disambig', '1');

  const resp = await fetch(url.toString(), {
    headers: { 'User-Agent': 'Zenith-AI-Agent/1.0' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!resp.ok) return null;

  const data = (await resp.json()) as DDGResult;

  const parts: string[] = [`Search: "${query}"\n`];
  let hasContent = false;

  // Direct answer (e.g. calculations, conversions)
  if (data.Answer) {
    parts.push(`Answer: ${data.Answer}`);
    hasContent = true;
  }

  // Definition
  if (data.Definition) {
    parts.push(`Definition: ${data.Definition}`);
    if (data.DefinitionSource) parts.push(`Source: ${data.DefinitionSource}`);
    hasContent = true;
  }

  // Abstract (Wikipedia-style summary)
  if (data.AbstractText) {
    parts.push(`\nSummary (${data.AbstractSource || 'unknown'}):\n${data.AbstractText}`);
    if (data.AbstractURL) parts.push(`Read more: ${data.AbstractURL}`);
    hasContent = true;
  }

  // Direct results
  if (data.Results && data.Results.length > 0) {
    parts.push('\nResults:');
    for (const r of data.Results.slice(0, 5)) {
      if (r.Text && r.FirstURL) {
        parts.push(`• ${r.Text.slice(0, 120)}\n  ${r.FirstURL}`);
      }
    }
    hasContent = true;
  }

  // Related topics (flatten nested)
  const topics: Array<{ Text: string; FirstURL: string }> = [];
  for (const topic of data.RelatedTopics || []) {
    if (topic.Text && topic.FirstURL) {
      topics.push({ Text: topic.Text, FirstURL: topic.FirstURL });
    } else if (topic.Topics) {
      for (const sub of topic.Topics) {
        topics.push(sub);
      }
    }
  }

  if (topics.length > 0 && !hasContent) {
    // Only show topics if we have no better content
    parts.push('\nRelated:');
    for (const t of topics.slice(0, 5)) {
      parts.push(`• ${t.Text.slice(0, 120)}\n  ${t.FirstURL}`);
    }
    hasContent = true;
  }

  if (!hasContent) return null;
  return parts.join('\n');
}

// ─── HTML Search Fallback ─────────────────────────────────────────────────────
// Scrapes DDG's lite HTML interface for regular search results.
// Returns clean title + snippet + URL for each result.

async function tryHtmlSearch(query: string, maxResults: number): Promise<string> {
  const url = new URL(DDG_HTML);
  url.searchParams.set('q', query);

  const resp = await fetch(url.toString(), {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; Zenith-AI-Agent/1.0)',
      Accept: 'text/html',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!resp.ok) {
    return `No results found for: "${query}"`;
  }

  const html = await resp.text();
  const results = parseHtmlResults(html, maxResults);

  if (results.length === 0) {
    return `No results found for: "${query}"\n\nTry rephrasing the query or use web_fetch with a direct URL.`;
  }

  const lines = [`Search: "${query}"\n`];
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    lines.push(`${i + 1}. ${r.title}`);
    if (r.snippet) lines.push(`   ${r.snippet}`);
    lines.push(`   ${r.url}\n`);
  }

  return lines.join('\n');
}

// ─── HTML Parser ──────────────────────────────────────────────────────────────

interface SearchResult {
  title: string;
  snippet: string;
  url: string;
}

function parseHtmlResults(html: string, max: number): SearchResult[] {
  const results: SearchResult[] = [];

  // Extract all result links and snippets via per-field regex passes
  const urlPattern = /class="result__url"[^>]*>([^<]+)</g;
  const titlePattern = /class="result__a"[^>]*>([^<]+)</g;
  const snipPattern = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;

  const urls: string[] = [];
  const titles: string[] = [];
  const snippets: string[] = [];

  let m: RegExpExecArray | null;

  while ((m = urlPattern.exec(html)) !== null) {
    urls.push(m[1].trim());
  }

  while ((m = titlePattern.exec(html)) !== null) {
    titles.push(m[1].trim());
  }

  while ((m = snipPattern.exec(html)) !== null) {
    // Strip inline HTML tags from snippet
    const clean = m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    snippets.push(clean);
  }

  const count = Math.min(max, urls.length, titles.length);
  for (let i = 0; i < count; i++) {
    const url = urls[i];
    if (!url || url.startsWith('//duckduckgo') || url.includes('duckduckgo.com')) continue;

    results.push({
      title: titles[i] || 'No title',
      snippet: snippets[i] || '',
      url: url.startsWith('http') ? url : `https://${url}`,
    });

    if (results.length >= max) break;
  }

  return results;
}
ZENITH_FILE_END_7x9q

mkdir -p "src/permissions"
cat > "src/permissions/permissionEngine.ts" << 'ZENITH_FILE_END_7x9q'
// src/permissions/permissionEngine.ts
// Permission system for Zenith.
//
// Inspired by Claude Code's leaked 4-tier permission model and bashSecurity.ts
// which contained 23 numbered security checks gating every shell command.
//
// Tiers:
//   DENY  — Never execute, regardless of user request
//   ASK   — Always prompt user before executing
//   ALLOW — Execute without prompting (safe read-only ops)
//   SESSION_APPROVED — User already approved this session

import * as readline from 'readline';
import type { PermissionLevel, ZenithConfig } from '../types.js';
import { printPermissionRequest, printToolDenied, c } from '../ui/renderer.js';

// ─── Security Rules ───────────────────────────────────────────────────────────

// DENY: Commands that should never execute, no matter what
const BASH_DENY: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /rm\s+-[rf]+\s+\/(?!\S)/, reason: 'rm -rf / (filesystem wipe)' },
  { pattern: /rm\s+-[rf]+\s+~\/?\s*$/, reason: 'rm -rf ~ (home directory wipe)' },
  { pattern: /:\(\)\s*\{\s*:\s*\|\s*:&\s*\}/, reason: 'Fork bomb detected' },
  { pattern: /mkfs\.(ext|fat|ntfs|btrfs|xfs)/, reason: 'Filesystem format command' },
  { pattern: /dd\s+.*of=\/dev\/(sd[a-z]|hd[a-z]|nvme\d+n\d+)\b/, reason: 'Direct disk write (dd)' },
  { pattern: />\s*\/dev\/(sd[a-z]|hd[a-z]|nvme\d+n\d+)\b/, reason: 'Redirect to raw disk device' },
  { pattern: /shred\s+.*\/dev\//, reason: 'shred on device' },
  { pattern: /wipefs/, reason: 'wipefs (filesystem signature wipe)' },
  { pattern: /hdparm\s+.*--destructive/, reason: 'hdparm destructive mode' },
  { pattern: /chmod\s+-R\s+[0-7]*7[0-7][0-7]\s+\/(?!\S)/, reason: 'chmod 777 on root' },
];

// ASK: Commands that need explicit user approval
const BASH_ASK: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bsudo\b/, reason: 'sudo (elevated privileges)' },
  { pattern: /\brm\s+(-[rf]+\s+)?[^-]/, reason: 'File deletion (rm)' },
  { pattern: /\bdd\b/, reason: 'dd (raw copy)' },
  { pattern: /curl[^|]*\|\s*(ba)?sh/, reason: 'curl-pipe-bash (remote code execution)' },
  { pattern: /wget[^|]*\|\s*(ba)?sh/, reason: 'wget-pipe-bash (remote code execution)' },
  { pattern: /\bchmod\s+-R\b/, reason: 'Recursive chmod' },
  { pattern: /\bchown\s+-R\b/, reason: 'Recursive chown' },
  { pattern: /\bpkill\b|\bkillall\b/, reason: 'Process termination' },
  { pattern: /\bsystemctl\s+(stop|disable|mask|kill)\b/, reason: 'Stopping system services' },
  { pattern: /\biptables\b|\bnftables\b/, reason: 'Firewall modification' },
  { pattern: /\bcrontab\b/, reason: 'Cron job modification' },
  { pattern: /\buseradd\b|\buserdel\b|\busermod\b/, reason: 'User account modification' },
  { pattern: /\bgroupadd\b|\bgroupdel\b|\bgroupmod\b/, reason: 'Group modification' },
  { pattern: /\bpasswd\b/, reason: 'Password change' },
  { pattern: /\bgit\s+push\s+.*--force\b/, reason: 'Force push to git remote' },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: 'Git hard reset' },
  { pattern: /\bgit\s+clean\s+-[^-]*f/, reason: 'Git clean (delete untracked files)' },
  { pattern: /\bnpm\s+publish\b/, reason: 'npm publish' },
  { pattern: /\bnpm\s+install\s+-g\b/, reason: 'Global npm install' },
  { pattern: /\bpip\s+install\b/, reason: 'pip install' },
  { pattern: /\bbrew\s+install\b/, reason: 'Homebrew install' },
  { pattern: /\bapt(-get)?\s+install\b|\byum\s+install\b|\bdnf\s+install\b/, reason: 'System package install' },
  { pattern: /\bdocker\s+rm\b|\bdocker\s+rmi\b/, reason: 'Docker resource deletion' },
];

// System directories — never write here
const SYSTEM_WRITE_DENY = [
  '/etc/', '/bin/', '/sbin/', '/usr/bin/', '/usr/sbin/',
  '/boot/', '/proc/', '/sys/', '/dev/', '/lib/', '/lib64/',
];

// ─── PermissionEngine ─────────────────────────────────────────────────────────

export class PermissionEngine {
  private config: ZenithConfig;
  /** Commands approved for the lifetime of this session */
  private sessionApprovedCommands = new Set<string>();

  constructor(config: ZenithConfig) {
    this.config = config;
  }

  // ── Bash Security ──────────────────────────────────────────────────────────

  checkBash(command: string): { level: PermissionLevel; reason: string } {
    // Check hard denies
    for (const rule of BASH_DENY) {
      if (rule.pattern.test(command)) {
        return { level: 'deny', reason: rule.reason };
      }
    }

    // Check session approvals
    if (this.sessionApprovedCommands.has(command)) {
      return { level: 'allow', reason: 'Session-approved' };
    }

    // Check ask patterns
    for (const rule of BASH_ASK) {
      if (rule.pattern.test(command)) {
        return { level: 'ask', reason: rule.reason };
      }
    }

    // Fall back to configured default
    return { level: this.config.permissions.bash, reason: 'Default bash policy' };
  }

  // ── File Write Security ────────────────────────────────────────────────────

  checkFileWrite(filePath: string): { level: PermissionLevel; reason: string } {
    const resolved = filePath.startsWith('/')
      ? filePath
      : `${process.cwd()}/${filePath}`;

    for (const sysPath of SYSTEM_WRITE_DENY) {
      if (resolved.startsWith(sysPath)) {
        return { level: 'deny', reason: `Cannot write to system directory: ${sysPath}` };
      }
    }

    // Also deny writing to ~/.zenith internal files directly
    // (Zenith manages those itself)
    if (resolved.includes('/.zenith/') && !resolved.includes('/projects/')) {
      return { level: 'deny', reason: 'Cannot write to Zenith internal config directly' };
    }

    return { level: this.config.permissions.fileWrite, reason: 'File write operation' };
  }

  // ── Main Permission Gate ───────────────────────────────────────────────────

  /**
   * Check permission for a tool call.
   * Returns true if the action should proceed, false if blocked/denied.
   */
  async check(toolName: string, detail: string): Promise<boolean> {
    // Read operations are always allowed
    if (toolName === 'read_file' || toolName === 'list_dir') {
      return true;
    }
    let level: PermissionLevel;
    let reason: string;

    if (toolName === 'bash') {
      ({ level, reason } = this.checkBash(detail));
    } else if (toolName === 'write_file' || toolName === 'edit_file') {
      ({ level, reason } = this.checkFileWrite(detail));
    } else if (toolName === 'web_fetch' || toolName === 'web_search') {
      level = this.config.permissions.webFetch;
      reason = toolName === 'web_search' ? 'Web search' : 'Web fetch';
    } else {
      level = 'ask';
      reason = `Unknown tool: ${toolName}`;
    }

    if (level === 'deny') {
      printToolDenied(reason);
      return false;
    }

    if (level === 'allow') {
      return true;
    }

    // 'ask' — prompt user
    return this.promptUser(toolName, detail, reason);
  }

  // ── User Prompt ────────────────────────────────────────────────────────────

  private async promptUser(
    toolName: string,
    detail: string,
    reason: string
  ): Promise<boolean> {
    printPermissionRequest(toolName, detail);
    console.log(`     Reason:  ${c('dim', reason)}`);

    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

      rl.question('', (answer) => {
        rl.close();
        const ans = answer.trim().toLowerCase();

        if (ans === 'always' || ans === 'a') {
          // Approve this specific command for the rest of the session
          this.sessionApprovedCommands.add(detail);
          console.log(`  ${c('green', '✓')}  Approved for this session`);
          resolve(true);
        } else if (ans === 'y' || ans === 'yes') {
          resolve(true);
        } else {
          console.log(`  ${c('yellow', '↩')}  Skipped`);
          resolve(false);
        }
      });
    });
  }

  // ── Session Approval Management ────────────────────────────────────────────

  clearSessionApprovals(): void {
    this.sessionApprovedCommands.clear();
  }

  getSessionApprovalCount(): number {
    return this.sessionApprovedCommands.size;
  }
}
ZENITH_FILE_END_7x9q

mkdir -p "src/ui"
cat > "src/ui/renderer.ts" << 'ZENITH_FILE_END_7x9q'
// src/ui/renderer.ts
// Terminal output formatting for Zenith
// Pure ANSI — zero runtime dependencies

// ─── ANSI Codes ──────────────────────────────────────────────────────────────

const E = '\x1b[';
export const ansi = {
  reset:    `${E}0m`,
  bold:     `${E}1m`,
  dim:      `${E}2m`,
  italic:   `${E}3m`,
  cyan:     `${E}36m`,
  blue:     `${E}34m`,
  green:    `${E}32m`,
  yellow:   `${E}33m`,
  red:      `${E}31m`,
  magenta:  `${E}35m`,
  white:    `${E}37m`,
  gray:     `${E}90m`,
  bgCyan:   `${E}46m`,
  clearLine:`\r${E}K`,
};

export function c(color: keyof typeof ansi, text: string): string {
  return `${ansi[color]}${text}${ansi.reset}`;
}

export function bold(text: string): string {
  return `${ansi.bold}${text}${ansi.reset}`;
}

export function dim(text: string): string {
  return `${ansi.dim}${text}${ansi.reset}`;
}

// ─── Header ──────────────────────────────────────────────────────────────────

export function printHeader(model: string): void {
  const modelShort = model.length > 30 ? model.slice(0, 28) + '…' : model;
  console.log(`
${c('cyan', '╔════════════════════════════════════════════╗')}
${c('cyan', '║')}  ${c('bold', c('white', '⚡ ZENITH'))}  ${c('dim', c('gray', '— Local AI Agent'))}              ${c('cyan', '║')}
${c('cyan', '║')}  ${c('dim', c('gray', `Model: ${modelShort}`))}   ${c('cyan', '║')}
${c('cyan', '╚════════════════════════════════════════════╝')}
`);
}

// ─── Conversation Turn Prefixes ───────────────────────────────────────────────

export function printUserPrefix(): void {
  process.stdout.write(`\n${c('blue', '┌─')} ${bold('You')}\n${c('blue', '└─')} `);
}

export function printAssistantPrefix(): void {
  process.stdout.write(`\n${c('cyan', '┌─')} ${bold(c('cyan', 'Zenith'))}\n`);
}

export function printAssistantResponse(text: string): void {
  const prefix = `${c('cyan', '│')} `;
  const lines = text.split('\n');
  for (const line of lines) {
    console.log(`${prefix}${line}`);
  }
  console.log(c('cyan', '└─'));
}

// ─── Tool Calls ──────────────────────────────────────────────────────────────

export function printToolCall(toolName: string, argsJson: string): void {
  const icon = toolIconMap[toolName] || '🔧';
  console.log(`\n  ${icon}  ${bold(c('yellow', toolName))}`);
  
  try {
    const args = JSON.parse(argsJson) as Record<string, unknown>;
    const preview = formatToolArgs(toolName, args);
    if (preview) {
      console.log(`     ${c('gray', preview)}`);
    }
  } catch {
    const truncated = argsJson.slice(0, 120);
    console.log(`     ${c('gray', truncated)}`);
  }
}

const toolIconMap: Record<string, string> = {
  read_file:   '📖',
  write_file:  '✏️ ',
  edit_file:   '🔏',
  list_dir:    '📂',
  bash:        '⚡',
  web_fetch:   '🌐',
  web_search:  '🔍',
};

function formatToolArgs(tool: string, args: Record<string, unknown>): string {
  switch (tool) {
    case 'bash':
      return String(args.command || '').slice(0, 100);
    case 'read_file':
    case 'write_file':
    case 'edit_file':
      return String(args.path || '');
    case 'list_dir':
      return String(args.path || '.') + (args.max_depth ? ` (depth: ${args.max_depth})` : '');
    case 'web_fetch':
      return String(args.url || '').slice(0, 80);
    default:
      return JSON.stringify(args).slice(0, 80);
  }
}

export function printToolResult(success: boolean, content: string): void {
  const icon = success ? c('green', '  ✓') : c('red', '  ✗');
  const lines = content.split('\n');
  const preview = lines.slice(0, 8).join('\n');
  const truncated = lines.length > 8;

  console.log(icon);
  if (preview.trim()) {
    const prefixed = preview.split('\n').map(l => `     ${c('gray', l)}`).join('\n');
    console.log(prefixed);
    if (truncated) {
      console.log(`     ${dim(`… ${lines.length - 8} more lines`)}`);
    }
  }
}

export function printToolDenied(reason: string): void {
  console.log(`  ${c('red', '⛔')} ${c('red', `Denied: ${reason}`)}`);
}

// ─── Permission Prompts ───────────────────────────────────────────────────────

export function printPermissionRequest(tool: string, detail: string): void {
  console.log(`\n  ${c('yellow', '⚠ ')} ${bold('Permission Required')}`);
  console.log(`     Tool:    ${c('yellow', tool)}`);
  console.log(`     Detail:  ${c('white', detail.slice(0, 120))}`);
  process.stdout.write(`     Allow?   ${c('dim', '[y/n/always] ')} `);
}

// ─── Status Messages ─────────────────────────────────────────────────────────

export function printInfo(msg: string): void {
  console.log(`  ${c('gray', 'ℹ')}  ${c('gray', msg)}`);
}

export function printSuccess(msg: string): void {
  console.log(`  ${c('green', '✓')}  ${c('green', msg)}`);
}

export function printError(msg: string): void {
  console.log(`  ${c('red', '✗')}  ${c('red', msg)}`);
}

export function printWarning(msg: string): void {
  console.log(`  ${c('yellow', '⚠')}  ${c('yellow', msg)}`);
}

export function printMemoryStatus(indexLines: number, topics: string[]): void {
  const topicStr = topics.length > 0 ? ` | topics: ${topics.join(', ')}` : '';
  console.log(`  ${c('magenta', '🧠')} ${c('dim', `Memory: ${indexLines} entries${topicStr}`)}`);
}

export function printSeparator(): void {
  console.log(c('gray', '  ' + '─'.repeat(50)));
}

// ─── Spinner ─────────────────────────────────────────────────────────────────

const SPINNER_FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

export interface Spinner {
  stop(finalMsg?: string): void;
  update(msg: string): void;
}

export function createSpinner(msg: string): Spinner {
  let frame = 0;
  let currentMsg = msg;

  const interval = setInterval(() => {
    const spinner = c('cyan', SPINNER_FRAMES[frame % SPINNER_FRAMES.length]);
    process.stdout.write(`\r  ${spinner}  ${c('gray', currentMsg)}`);
    frame++;
  }, 80);

  return {
    stop(finalMsg?: string) {
      clearInterval(interval);
      process.stdout.write(ansi.clearLine);
      if (finalMsg) {
        console.log(`  ${c('cyan', '✦')}  ${c('dim', finalMsg)}`);
      }
    },
    update(newMsg: string) {
      currentMsg = newMsg;
    },
  };
}

// ─── Help ─────────────────────────────────────────────────────────────────────

export function printHelp(): void {
  const cmd = (s: string) => c('cyan', s);
  console.log(`
${bold('Zenith Commands')}
  ${cmd('/help')}                 Show this help
  ${cmd('/exit')} or ${cmd('/quit')}        Exit Zenith
  ${cmd('/clear')}                Clear conversation history
  ${cmd('/compact')}              Summarize + compress conversation history
  ${cmd('/memory')}               Show memory index and loaded topics
  ${cmd('/dream')}                Run memory consolidation now (Dream engine)
  ${cmd('/init')}                 Create ZENITH.md project instructions file
  ${cmd('/reload')}               Reload ZENITH.md and memory into system prompt
  ${cmd('/kairos')}               Show KAIROS proactive agent status
  ${cmd('/kairos start')}         Start KAIROS background agent
  ${cmd('/kairos stop')}          Stop KAIROS background agent
  ${cmd('/model [name]')}         Show or change the active model
  ${cmd('/tools')}                List available tools
  ${cmd('/permissions')}          Show current permission settings
  ${cmd('/session')}              Show current session info
  ${cmd('/project')}              Show current project info
`);
}

export function printTools(): void {
  const tools = [
    ['read_file',  '📖', 'Read any file, with optional line range'],
    ['write_file', '✏️ ', 'Create or overwrite a file'],
    ['edit_file',  '🔏', 'Surgical str_replace edit (requires unique match)'],
    ['list_dir',   '📂', 'List directory tree up to configurable depth'],
    ['bash',       '⚡', 'Execute shell commands with permission checks'],
    ['web_fetch',  '🌐', 'Fetch and extract content from any URL'],
    ['web_search', '🔍', 'Search the web via DuckDuckGo (no API key needed)'],
  ];
  console.log(`\n${bold('Available Tools')}`);
  for (const [name, icon, desc] of tools) {
    console.log(`  ${icon}  ${c('yellow', name.padEnd(12))} ${c('gray', desc)}`);
  }
  console.log('');
}
ZENITH_FILE_END_7x9q


# ── Launcher ───────────────────────────────────────────────────────────────────
cat > "zenith.sh" << 'ZENITH_FILE_END_7x9q'
#!/bin/bash
export PATH="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/node/bin:$PATH"
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec npx tsx src/index.ts
ZENITH_FILE_END_7x9q
chmod +x zenith.sh

# ── Install deps ───────────────────────────────────────────────────────────────
echo ""
echo "Installing npm dependencies..."
export PATH="$DIR/node/bin:$PATH"
npm install

echo ""
echo "Type checking..."
npx tsc --noEmit && echo "✓ Zero type errors" || echo "⚠ Type errors found"

echo ""
echo "Done! Start Zenith with:"
echo "  bash /mnt/w/ZenithAI/zenith.sh"
echo ""
echo "Or add alias to ~/.bashrc:"
echo "  echo \"alias zenith='bash /mnt/w/ZenithAI/zenith.sh'\" >> ~/.bashrc"
