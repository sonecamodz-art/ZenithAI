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


