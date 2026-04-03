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

// ─── Markdown Renderer ───────────────────────────────────────────────────────
// Converts common markdown to ANSI — keeps it readable without a dep.

function renderInline(text: string): string {
  // Bold must run before italic to avoid **x* confusion
  text = text.replace(/\*\*(.+?)\*\*/g, `${ansi.bold}$1${ansi.reset}`);
  text = text.replace(/__(.+?)__/g, `${ansi.bold}$1${ansi.reset}`);
  // Italic: single * or _ (not adjacent to another of the same)
  text = text.replace(/(?<!\*)\*([^*\n]+)\*(?!\*)/g, `${ansi.italic}$1${ansi.reset}`);
  text = text.replace(/(?<!_)_([^_\n]+)_(?!_)/g, `${ansi.italic}$1${ansi.reset}`);
  // Inline code
  text = text.replace(/`([^`\n]+)`/g, `${ansi.yellow}$1${ansi.reset}`);
  return text;
}

function renderMarkdown(text: string): string {
  const inputLines = text.split('\n');
  const out: string[] = [];
  let inCode = false;

  for (const line of inputLines) {
    // ── Fenced code block delimiters ─────────────────────────────────
    if (line.startsWith('```')) {
      if (!inCode) {
        inCode = true;
        const lang = line.slice(3).trim();
        out.push(c('gray', '  ┌' + (lang ? ` ${lang}` : '')));
      } else {
        inCode = false;
        out.push(c('gray', '  └'));
      }
      continue;
    }

    if (inCode) {
      out.push(`  ${c('gray', line)}`);
      continue;
    }

    // ── Headers ──────────────────────────────────────────────────────
    const hdr = line.match(/^(#{1,3})\s+(.*)/);
    if (hdr) {
      const content = renderInline(hdr[2]);
      if (hdr[1].length === 1) out.push(`${ansi.bold}${ansi.white}${content}${ansi.reset}`);
      else if (hdr[1].length === 2) out.push(`${ansi.bold}${content}${ansi.reset}`);
      else out.push(`${ansi.bold}${ansi.cyan}${content}${ansi.reset}`);
      continue;
    }

    // ── Horizontal rule ───────────────────────────────────────────────
    if (/^[-*_]{3,}\s*$/.test(line)) {
      out.push(c('gray', '─'.repeat(44)));
      continue;
    }

    // ── Blockquote ────────────────────────────────────────────────────
    const bq = line.match(/^>\s?(.*)/);
    if (bq) {
      out.push(`${c('gray', '▎')} ${c('gray', renderInline(bq[1]))}`);
      continue;
    }

    // ── Bullet list ───────────────────────────────────────────────────
    const bullet = line.match(/^(\s*)([-*+])\s+(.*)/);
    if (bullet) {
      out.push(`${bullet[1]}${c('cyan', '•')} ${renderInline(bullet[3])}`);
      continue;
    }

    // ── Numbered list ─────────────────────────────────────────────────
    const numbered = line.match(/^(\s*)(\d+)\.\s+(.*)/);
    if (numbered) {
      out.push(`${numbered[1]}${c('cyan', numbered[2] + '.')} ${renderInline(numbered[3])}`);
      continue;
    }

    // ── Regular text ──────────────────────────────────────────────────
    out.push(renderInline(line));
  }

  return out.join('\n');
}

export function printAssistantResponse(text: string): void {
  const rendered = renderMarkdown(text);
  const prefix = `${c('cyan', '│')} `;
  const lines = rendered.split('\n');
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
      console.log(`     ${dim(`… ${lines.length - 8} more lines`)}  ${c('gray', '[/expand to view all]')}`);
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
  ${cmd('/undo')}                 Remove last message exchange from context
  ${cmd('/retry')}                Re-run last message with a fresh response
  ${cmd('/memory')}               Show memory index and loaded topics
  ${cmd('/dream')}                Run memory consolidation now (Dream engine)
  ${cmd('/expand [n]')}           View full content of truncated tool result (n=1 is most recent)
  ${cmd('/expand list')}          List all stored tool results in buffer
  ${cmd('/history')}              Show abbreviated conversation context
  ${cmd('/save <filename>')}      Save last response to a file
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
    ['web_search',      '🔍', 'Search the web via DuckDuckGo (no API key needed)'],
    ['search_in_files', '🔎', 'Grep-style search across files (read-only, no permission needed)'],
  ];
  console.log(`\n${bold('Available Tools')}`);
  for (const [name, icon, desc] of tools) {
    console.log(`  ${icon}  ${c('yellow', name.padEnd(12))} ${c('gray', desc)}`);
  }
  console.log('');
}
