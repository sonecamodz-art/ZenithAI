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

export const ALWAYS_IGNORE = new Set([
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

// ─── search_in_files ──────────────────────────────────────────────────────────
// Read-only grep across a directory tree. No permission prompt needed.

export function searchInFiles(
  pattern: string,
  directory: string,
  fileGlob: string | undefined,
  maxResults: number,
  cwd: string
): ToolResult {
  const absDir = resolve(directory === '.' ? cwd : (directory.startsWith('/') ? directory : join(cwd, directory)));

  if (!existsSync(absDir)) {
    return { success: false, output: '', error: `Directory not found: ${directory}` };
  }

  let regex: RegExp;
  try {
    regex = new RegExp(pattern, 'i');
  } catch {
    return { success: false, output: '', error: `Invalid regex pattern: "${pattern}"` };
  }

  // Convert simple glob (*.ts) to regex that tests filenames
  const extRegex = fileGlob
    ? new RegExp('^' + fileGlob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$')
    : null;

  const results: string[] = [];

  function walk(dir: string): void {
    if (results.length >= maxResults) return;
    let entries: import('fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as import('fs').Dirent[];
    } catch { return; }

    for (const entry of entries) {
      if (results.length >= maxResults) break;
      if (ALWAYS_IGNORE.has(entry.name)) continue;

      const fullPath = join(dir, entry.name);

      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        if (extRegex && !extRegex.test(entry.name)) continue;

        let content: string;
        try {
          const buf = readFileSync(fullPath);
          if (buf.slice(0, 512).includes(0)) continue; // skip binary files
          content = buf.toString('utf-8');
        } catch { continue; }

        const lines = content.split('\n');
        const relPath = fullPath.startsWith(absDir + '/')
          ? fullPath.slice(absDir.length + 1)
          : fullPath;

        for (let i = 0; i < lines.length && results.length < maxResults; i++) {
          if (regex.test(lines[i])) {
            results.push(`${relPath}:${i + 1}: ${lines[i].trim().slice(0, 120)}`);
          }
        }
      }
    }
  }

  walk(absDir);

  if (results.length === 0) {
    const filterNote = fileGlob ? ` in ${fileGlob} files` : '';
    return { success: true, output: `No matches for "${pattern}"${filterNote}.` };
  }

  const capped = results.length >= maxResults;
  const header = `${results.length} match${results.length !== 1 ? 'es' : ''}${capped ? ` (capped at ${maxResults})` : ''}:`;
  return { success: true, output: `${header}\n\n${results.join('\n')}` };
}
