#!/bin/bash
# Run this from WSL to patch queryEngine.ts in place
# Usage: bash fix_queryengine.sh

TARGET="/mnt/w/ZenithAI/src/queryEngine.ts"

echo "Writing fixed queryEngine.ts to $TARGET ..."

cat > "$TARGET" << 'ENDOFFILE'
// src/queryEngine.ts
// Agentic loop with fallback parser for inline tool calls.
// Some Ollama models ignore the function-calling API and print tool calls
// as JSON code blocks in text. This handles both formats.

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

// ─── Inline tool call parser ──────────────────────────────────────────────────
// Handles models that print: ```json\n{"name":"tool","arguments":{...}}\n```

interface InlineToolCall {
  name: string;
  arguments: Record<string, unknown>;
}

function extractInlineToolCalls(text: string): InlineToolCall[] {
  const validTools = new Set(TOOL_DEFINITIONS.map(t => t.function.name));
  const results: InlineToolCall[] = [];

  // Match ```json ... ``` blocks and bare JSON objects containing "name" + "arguments"
  const blockRe = /```(?:json)?\s*([\s\S]*?)```/g;
  let m: RegExpExecArray | null;

  while ((m = blockRe.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1].trim()) as { name?: string; arguments?: unknown };
      if (
        typeof parsed.name === 'string' &&
        validTools.has(parsed.name) &&
        typeof parsed.arguments === 'object' &&
        parsed.arguments !== null
      ) {
        results.push({ name: parsed.name, arguments: parsed.arguments as Record<string, unknown> });
      }
    } catch { /* not JSON */ }
  }

  return results;
}

function stripCodeBlocks(text: string): string {
  return text.replace(/```(?:json)?\s*[\s\S]*?```/g, '').trim();
}

// ─── QueryEngine ──────────────────────────────────────────────────────────────

export class QueryEngine {
  private client: OpenAI;
  private config: ZenithConfig;
  private permissions: PermissionEngine;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.permissions = new PermissionEngine(config);
    this.client = new OpenAI({ baseURL: config.ollamaBaseUrl, apiKey: 'ollama' });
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

      // ── Path A: model used proper API tool calls ──────────────────────
      if (llmMsg.tool_calls && llmMsg.tool_calls.length > 0) {
        history.push({
          role: 'assistant',
          content: llmMsg.content ?? null,
          tool_calls: llmMsg.tool_calls,
        });

        if (iteration === this.config.maxToolIterations - 1) {
          finalResponse = 'Maximum steps reached.';
          break;
        }

        for (const tc of llmMsg.tool_calls) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(tc.function.arguments) as Record<string, unknown>; } catch { /* ok */ }

          printToolCall(tc.function.name, tc.function.arguments);
          const allowed = await this.permissions.check(tc.function.name, getDetail(tc.function.name, args));
          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied.' }
            : await executeTool(tc.function.name, args, this.config.projectPath);

          printToolResult(result.success, result.error ?? result.output);
          toolCallCount++;
          history.push({
            role: 'tool',
            tool_call_id: tc.id,
            content: result.success ? result.output : `ERROR: ${result.error}\n${result.output}`,
          });
        }
        continue;
      }

      // ── Path B: model printed tool calls as ```json``` blocks ─────────
      const textContent = llmMsg.content ?? '';
      const inlineCalls = extractInlineToolCalls(textContent);

      if (inlineCalls.length > 0) {
        if (iteration === this.config.maxToolIterations - 1) {
          finalResponse = 'Maximum steps reached.';
          break;
        }

        // Strip the code blocks before adding to history
        const cleanText = stripCodeBlocks(textContent);
        history.push({ role: 'assistant', content: cleanText || null });

        for (const call of inlineCalls) {
          printToolCall(call.name, JSON.stringify(call.arguments));
          const allowed = await this.permissions.check(call.name, getDetail(call.name, call.arguments));
          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied.' }
            : await executeTool(call.name, call.arguments, this.config.projectPath);

          printToolResult(result.success, result.error ?? result.output);
          toolCallCount++;

          // Feed result back as user message (no tool_call_id needed for inline path)
          history.push({
            role: 'user',
            content: `[Result of ${call.name}]:\n${result.success ? result.output : `ERROR: ${result.error}\n${result.output}`}`,
          });
        }
        continue;
      }

      // ── Path C: no tool calls — final answer ───────────────────────────
      history.push({ role: 'assistant', content: textContent });
      finalResponse = textContent;
      break;
    }

    const resultMessages: Message[] = history.map(h => {
      const base: Message = {
        role: h.role as Message['role'],
        content: typeof h.content === 'string' ? h.content : h.content == null ? null : JSON.stringify(h.content),
      };
      if ('tool_calls' in h && h.tool_calls) {
        base.tool_calls = h.tool_calls.map(tc => ({
          id: tc.id, type: 'function' as const,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        }));
      }
      if ('tool_call_id' in h && h.tool_call_id) base.tool_call_id = h.tool_call_id;
      return base;
    });

    return { response: finalResponse, messages: resultMessages, toolCallCount };
  }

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
    } catch (e: unknown) { return { ok: false, error: (e as Error).message }; }
  }

  getPermissions(): PermissionEngine { return this.permissions; }
}

function getDetail(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'bash':       return String(args.command ?? '');
    case 'write_file':
    case 'edit_file':
    case 'read_file':  return String(args.path ?? '');
    case 'web_fetch':  return String(args.url ?? '');
    case 'list_dir':   return String(args.path ?? '.');
    default:           return JSON.stringify(args).slice(0, 120);
  }
}
ENDOFFILE

echo "Done. Restart Zenith:"
echo "  bash /mnt/w/ZenithAI/zenith.sh"
