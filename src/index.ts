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
import { spawnSync } from 'child_process';
import { writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { loadConfig, ensureDirectories, getMemoryDir, getSessionDir } from './config.js';
import { QueryEngine } from './queryEngine.js';
import { MemoryManager } from './memory/memoryManager.js';
import { SessionLogger } from './memory/sessionLogger.js';
import { DreamEngine } from './dream.js';
import { KairosAgent, DEFAULT_KAIROS_CONFIG } from './kairos.js';
import { loadZenithMd, createStarterZenithMd } from './zenithMd.js';
import { buildSystemPrompt, buildMemoryExtractionPrompt, buildCompactionPrompt } from './systemPrompt.js';
import type { Message } from './types.js';
import { toolResultBuffer } from './ui/toolResultBuffer.js';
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
  // Use a mutable copy so /kairos start doesn't pollute the exported constant
  const kairosConfig = { ...DEFAULT_KAIROS_CONFIG };
  const kairos = new KairosAgent(config, kairosConfig);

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
  let pendingReplay: string | null = null;          // set by /retry
  let currentAbortController: AbortController | null = null; // set during query

  // ── Readline setup ───────────────────────────────────────────────────────
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  // Handle Ctrl+C — cancel in-flight query if running, otherwise show exit hint
  rl.on('SIGINT', () => {
    if (currentAbortController) {
      currentAbortController.abort();
      currentAbortController = null;
      process.stdout.write('\n');
      printWarning('Request cancelled');
    } else {
      console.log('\n');
      printInfo('Use /exit to quit Zenith');
      printUserPrefix();
    }
  });

  const getInput = (): Promise<string> =>
    new Promise((resolve) => {
      printUserPrefix();
      rl.once('line', (firstLine) => {
        const trimmed = firstLine.trim();
        if (trimmed === '"""') {
          // Multi-line mode: keep collecting until another """ on its own line
          const lines: string[] = [];
          printInfo('Multi-line mode — type """ on its own line to submit');
          const readMore = () => {
            process.stdout.write(`${c('blue', '··')} `);
            rl.once('line', (line) => {
              if (line.trim() === '"""') {
                resolve(lines.join('\n'));
              } else {
                lines.push(line);
                readMore();
              }
            });
          };
          readMore();
        } else {
          resolve(trimmed);
        }
      });
    });

  // Graceful shutdown on SIGTERM / uncaught errors
  process.on('SIGTERM', () => {
    kairos.stop();
    rl.close();
    process.exit(0);
  });

  process.on('uncaughtException', (err: Error) => {
    process.stderr.write(`\nFatal: ${err.message}\n`);
    kairos.stop();
    process.exit(1);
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

      // ── /undo ─────────────────────────────────────────────────────────
      case 'undo': {
        const lastUserIdx = conversationHistory.map(m => m.role).lastIndexOf('user');
        if (lastUserIdx === -1) {
          printInfo('Nothing to undo');
          return true;
        }
        const removed = conversationHistory.splice(lastUserIdx);
        printSuccess(`Undid last exchange (${removed.length} message${removed.length !== 1 ? 's' : ''} removed)`);
        return true;
      }

      // ── /retry ────────────────────────────────────────────────────────
      case 'retry': {
        const lastUserIdx = conversationHistory.map(m => m.role).lastIndexOf('user');
        if (lastUserIdx === -1) {
          printInfo('No message to retry');
          return true;
        }
        const msg = String(conversationHistory[lastUserIdx].content ?? '');
        conversationHistory.splice(lastUserIdx);
        pendingReplay = msg;
        printInfo(`Retrying: ${msg.slice(0, 70)}${msg.length > 70 ? '…' : ''}`);
        return true;
      }

      // ── /expand ───────────────────────────────────────────────────────
      case 'expand': {
        // /expand list — show buffer contents
        if (args[0] === 'list') {
          const all = toolResultBuffer.list();
          if (all.length === 0) {
            printInfo('No tool results in buffer yet');
            return true;
          }
          console.log(`\n${bold('Stored tool results')} ${dim('(most recent = /expand 1)')}`);
          const reversed = [...all].reverse();
          reversed.forEach((r, i) => {
            const lines = r.fullContent.split('\n').length;
            console.log(
              `  ${c('cyan', String(i + 1).padStart(2))}  ` +
              `${c('yellow', r.toolName.padEnd(16))} ` +
              `${dim(`${lines} lines · ${r.success ? 'ok' : 'err'} · ${r.timestamp.toLocaleTimeString()}`)}`
            );
          });
          console.log('');
          return true;
        }

        // /expand [n] — show full result n (default 1 = most recent)
        const n = args[0] ? parseInt(args[0], 10) : 1;
        if (isNaN(n) || n < 1) {
          printInfo('Usage: /expand [n]  or  /expand list');
          return true;
        }

        const stored = toolResultBuffer.getByIndex(n);
        if (!stored) {
          printInfo(
            n === 1
              ? 'No tool results stored yet — run a tool first'
              : `No result #${n} in buffer (use /expand list to see what's stored)`
          );
          return true;
        }

        const lines = stored.fullContent.split('\n');
        const status = stored.success ? c('green', 'success') : c('red', 'error');
        console.log(
          `\n${bold(stored.toolName)} ${dim(`· ${lines.length} lines · ${status} · ${stored.timestamp.toLocaleTimeString()}`)}`
        );

        if (process.stdout.isTTY && lines.length > 80) {
          // Pipe through less for very long output so the user can scroll
          const tmp = join(tmpdir(), `zenith-expand-${Date.now()}.txt`);
          try {
            writeFileSync(tmp, stored.fullContent, 'utf-8');
            spawnSync('less', ['-R', tmp], { stdio: 'inherit' });
          } catch {
            // less not available — fall back to printing
            for (const line of lines) console.log(`  ${c('gray', line)}`);
          }
        } else {
          for (const line of lines) console.log(`  ${c('gray', line)}`);
        }
        console.log('');
        return true;
      }

      // ── /history ──────────────────────────────────────────────────────
      case 'history': {
        if (conversationHistory.length === 0) {
          printInfo('No conversation history yet');
          return true;
        }
        const PREVIEW_LEN = 80;
        const visible = conversationHistory.filter(m => m.role !== 'tool');
        console.log(`\n${bold('Conversation History')} ${dim(`(${conversationHistory.length} messages in context)`)}`);
        for (const msg of visible) {
          const roleColor = msg.role === 'user' ? 'blue' : msg.role === 'assistant' ? 'cyan' : 'yellow';
          const raw = String(msg.content ?? '').replace(/\n/g, ' ').trim();
          const preview = raw.length > PREVIEW_LEN ? raw.slice(0, PREVIEW_LEN) + '…' : raw;
          console.log(`  ${c(roleColor as Parameters<typeof c>[0], msg.role.padEnd(10))} ${dim(preview || '(tool calls)')}`);
        }
        console.log('');
        return true;
      }

      // ── /save ─────────────────────────────────────────────────────────
      case 'save': {
        const filename = args.join(' ');
        if (!filename) {
          printInfo('Usage: /save <filename>');
          return true;
        }
        const lastAssistant = [...conversationHistory].reverse().find(m => m.role === 'assistant');
        if (!lastAssistant?.content) {
          printInfo('No response to save');
          return true;
        }
        try {
          writeFileSync(filename, String(lastAssistant.content), 'utf-8');
          printSuccess(`Saved to ${filename}`);
        } catch (e: unknown) {
          printError(`Could not save: ${(e as Error).message}`);
        }
        return true;
      }

      // ── /compact ──────────────────────────────────────────────────────
      case 'compact': {
        if (conversationHistory.length < 8) {
          printInfo('History is short — no compaction needed');
          return true;
        }

        // Keep the last 4 messages, summarize everything before.
        // Walk the split point forward until keep starts on a user message —
        // a tool message without its paired assistant call causes API errors.
        let keep = conversationHistory.slice(-4);
        const firstUserInKeep = keep.findIndex(m => m.role === 'user');
        if (firstUserInKeep > 0) keep = keep.slice(firstUserInKeep);
        const toSummarize = conversationHistory.slice(0, conversationHistory.length - keep.length);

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
            kairosConfig.enabled = true;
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
      if (pendingReplay !== null) {
        // /retry was invoked — re-run the saved message as if the user typed it
        input = pendingReplay;
        pendingReplay = null;
      } else {
        continue;
      }
    }

    // ── Log user message ────────────────────────────────────────────────
    session.log({ role: 'user', content: input });

    // Add to conversation history
    conversationHistory.push({ role: 'user', content: input });

    // Warn when context window is getting full
    const ctxRatio = conversationHistory.length / config.contextWindowMessages;
    if (ctxRatio >= 0.85) {
      printWarning(`Context ${Math.round(ctxRatio * 100)}% full (${conversationHistory.length}/${config.contextWindowMessages} messages) — consider /compact`);
    }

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

      currentAbortController = new AbortController();
      const result = await engine.query(contextMessages, systemPrompt, currentAbortController.signal);
      currentAbortController = null;

      response = result.response;
      toolCallCount = result.toolCallCount;

      // Sync the conversation history with what the engine returned
      // (engine adds tool call messages to history internally)
      conversationHistory.length = 0;
      conversationHistory.push(...result.messages.filter(m => m.role !== 'system'));

    } catch (e: unknown) {
      currentAbortController = null;
      const err = e as Error;
      // AbortError = user pressed Ctrl+C — warning already shown in SIGINT handler
      if (err.name === 'AbortError' || err.message?.includes('aborted')) {
        if (conversationHistory[conversationHistory.length - 1]?.role === 'user') {
          conversationHistory.pop();
        }
        printUserPrefix();
        continue;
      }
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
  return [first, ...recent];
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
