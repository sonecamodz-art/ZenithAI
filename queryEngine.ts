// src/queryEngine.ts
// The core agentic loop for Zenith.
//
// Includes a fallback parser for models (like qwen2.5-coder via Ollama) that
// sometimes output tool calls as JSON in their text response instead of using
// the proper function-calling API format.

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

// ─── Tool call patterns emitted by models that don't use the API format ───────
// Matches: ```json\n{"name":"tool","arguments":{...}}\n```
// or just:  {"name":"tool","arguments":{...}}
// or:       <tool_call>{"name":"...","arguments":{...}}</tool_call>
const INLINE_TOOL_PATTERNS = [
  /```(?:json)?\s*\n?\s*(\{[\s\S]*?"name"\s*:\s*"(\w+)"[\s\S]*?"arguments"\s*:[\s\S]*?\})\s*\n?```/g,
  /<tool_call>\s*(\{[\s\S]*?"name"\s*:\s*"(\w+)"[\s\S]*?"arguments"\s*:[\s\S]*?\})\s*<\/tool_call>/g,
  /(\{"name"\s*:\s*"(\w+)"\s*,\s*"arguments"\s*:\s*\{[\s\S]*?\}\s*\})/g,
];

interface ParsedInlineToolCall {
  name: string;
  arguments: Record<string, unknown>;
  raw: string;
}

function parseInlineToolCalls(text: string): ParsedInlineToolCall[] {
  const results: ParsedInlineToolCall[] = [];
  const seen = new Set<string>();
  const validTools = new Set(TOOL_DEFINITIONS.map(t => t.function.name));

  for (const pattern of INLINE_TOOL_PATTERNS) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const jsonStr = match[1];
      if (seen.has(jsonStr)) continue;
      seen.add(jsonStr);
      try {
        const parsed = JSON.parse(jsonStr) as { name?: string; arguments?: Record<string, unknown> };
        if (
          parsed.name &&
          validTools.has(parsed.name) &&
          typeof parsed.arguments === 'object'
        ) {
          results.push({
            name: parsed.name,
            arguments: parsed.arguments ?? {},
            raw: jsonStr,
          });
        }
      } catch { /* not valid JSON, skip */ }
    }
  }

  return results;
}

// Strip inline tool call blocks from the response text so they don't show to user
function stripInlineToolCalls(text: string, calls: ParsedInlineToolCall[]): string {
  let clean = text;
  for (const call of calls) {
    // Remove the surrounding code block if present
    clean = clean
      .replace(new RegExp('```(?:json)?\\s*\\n?\\s*' + escapeRegex(call.raw) + '\\s*\\n?```', 'g'), '')
      .replace(new RegExp('<tool_call>\\s*' + escapeRegex(call.raw) + '\\s*</tool_call>', 'g'), '')
      .replace(call.raw, '');
  }
  return clean.trim();
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ─── QueryEngine ──────────────────────────────────────────────────────────────

export class QueryEngine {
  private client: OpenAI;
  private config: ZenithConfig;
  private permissions: PermissionEngine;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.permissions = new PermissionEngine(config);
    this.client = new OpenAI({
      baseURL: config.ollamaBaseUrl,
      apiKey: 'ollama',
    });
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

      // ── Check for proper API-format tool calls ──────────────────────────
      const hasApiToolCalls = llmMsg.tool_calls && llmMsg.tool_calls.length > 0;

      // ── Fallback: check if model printed tool calls inline as text ──────
      const textContent = llmMsg.content ?? '';
      const inlineToolCalls = !hasApiToolCalls ? parseInlineToolCalls(textContent) : [];
      const hasInlineToolCalls = inlineToolCalls.length > 0;

      // ── No tool calls at all → final answer ────────────────────────────
      if (!hasApiToolCalls && !hasInlineToolCalls) {
        finalResponse = textContent;

        history.push({
          role: 'assistant',
          content: textContent,
        });
        break;
      }

      // ── Max iterations guard ───────────────────────────────────────────
      if (iteration === this.config.maxToolIterations - 1) {
        finalResponse = 'I reached the maximum number of steps. Here is what I completed.';
        break;
      }

      // ── Execute API-format tool calls ──────────────────────────────────
      if (hasApiToolCalls && llmMsg.tool_calls) {
        history.push({
          role: 'assistant',
          content: llmMsg.content ?? null,
          tool_calls: llmMsg.tool_calls,
        });

        for (const toolCall of llmMsg.tool_calls) {
          const toolName = toolCall.function.name;
          let toolArgs: Record<string, unknown> = {};
          try {
            toolArgs = JSON.parse(toolCall.function.arguments) as Record<string, unknown>;
          } catch { /* bad JSON */ }

          printToolCall(toolName, toolCall.function.arguments);
          const allowed = await this.permissions.check(toolName, getPermissionDetail(toolName, toolArgs));

          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied. Suggest an alternative.' }
            : await executeTool(toolName, toolArgs, this.config.projectPath);

          printToolResult(result.success, result.error ?? result.output);
          toolCallCount++;

          history.push({
            role: 'tool',
            tool_call_id: toolCall.id,
            content: result.success ? result.output : `ERROR: ${result.error ?? 'Unknown'}\n${result.output}`,
          });
        }
      }

      // ── Execute inline (fallback) tool calls ───────────────────────────
      if (hasInlineToolCalls) {
        // Add assistant message with tool calls stripped out
        const cleanText = stripInlineToolCalls(textContent, inlineToolCalls);
        history.push({
          role: 'assistant',
          content: cleanText || null,
        });

        for (const call of inlineToolCalls) {
          

          printToolCall(call.name, JSON.stringify(call.arguments));
          const allowed = await this.permissions.check(call.name, getPermissionDetail(call.name, call.arguments));

          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied. Suggest an alternative.' }
            : await executeTool(call.name, call.arguments, this.config.projectPath);

          printToolResult(result.success, result.error ?? result.output);
          toolCallCount++;

          // Inject result as user message (since we can't use tool role without a matching tool_call_id)
          history.push({
            role: 'user',
            content: `[Tool result for ${call.name}]\n${result.success ? result.output : `ERROR: ${result.error ?? 'Unknown'}\n${result.output}`}`,
          });
        }
      }
    }

    // Map history back to our Message type
    const resultMessages: Message[] = history.map(h => {
      const base: Message = {
        role: h.role as Message['role'],
        content:
          typeof h.content === 'string' ? h.content
          : h.content == null ? null
          : JSON.stringify(h.content),
      };
      if ('tool_calls' in h && h.tool_calls) {
        base.tool_calls = h.tool_calls.map(tc => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.function.name, arguments: tc.function.arguments },
        }));
      }
      if ('tool_call_id' in h && h.tool_call_id) {
        base.tool_call_id = h.tool_call_id;
      }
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
    } catch (e: unknown) {
      return { ok: false, error: (e as Error).message };
    }
  }

  getPermissions(): PermissionEngine { return this.permissions; }
}

function getPermissionDetail(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'bash':        return String(args.command ?? '');
    case 'write_file':
    case 'edit_file':
    case 'read_file':   return String(args.path ?? '');
    case 'web_fetch':   return String(args.url ?? '');
    case 'list_dir':    return String(args.path ?? '.');
    default:            return JSON.stringify(args).slice(0, 120);
  }
}
