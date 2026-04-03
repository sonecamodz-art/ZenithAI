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
