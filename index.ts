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
