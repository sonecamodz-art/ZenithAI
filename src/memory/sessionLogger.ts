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
