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
  searchInFiles,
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

  {
    type: 'function',
    function: {
      name: 'search_in_files',
      description:
        'Search for a regex pattern across files in a directory (like grep -r). ' +
        'Read-only — no permission prompt required. ' +
        'Returns matching lines with file:line references. ' +
        'Prefer this over bash grep to avoid interrupting the user.',
      parameters: {
        type: 'object',
        properties: {
          pattern: {
            type: 'string',
            description: 'Regex pattern to search for (case-insensitive)',
          },
          directory: {
            type: 'string',
            description: 'Directory to search in (default: current working directory)',
          },
          file_pattern: {
            type: 'string',
            description: 'Filename glob filter, e.g. "*.ts" or "*.py" (default: all files)',
          },
          max_results: {
            type: 'number',
            description: 'Maximum matching lines to return (default: 50, max: 200)',
          },
        },
        required: ['pattern'],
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

    case 'search_in_files':
      return searchInFiles(
        args.pattern as string,
        (args.directory as string | undefined) ?? '.',
        args.file_pattern as string | undefined,
        Math.min((args.max_results as number | undefined) ?? 50, 200),
        cwd ?? process.cwd()
      );

    default:
      return {
        success: false,
        output: '',
        error: `Unknown tool: "${name}". Available: read_file, write_file, edit_file, list_dir, bash, web_fetch, web_search, search_in_files`,
      };
  }
}
