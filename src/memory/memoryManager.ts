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
