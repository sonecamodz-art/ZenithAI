// src/queryEngine.ts
import OpenAI from 'openai';
import type { ZenithConfig, Message, QueryResult, ToolResult } from './types.js';
import { TOOL_DEFINITIONS, executeTool } from './tools/registry.js';
import { PermissionEngine } from './permissions/permissionEngine.js';
import { printToolCall, printToolResult, printAssistantPrefix, createSpinner, printInfo, dim } from './ui/renderer.js';
import { toolResultBuffer } from './ui/toolResultBuffer.js';

interface InlineToolCall { name: string; arguments: Record<string, unknown>; }

function extractToolCalls(text: string): InlineToolCall[] {
  const validTools = new Set(TOOL_DEFINITIONS.map(t => t.function.name));
  const results: InlineToolCall[] = [];
  const seen = new Set<string>();

  // Strategy: find ALL JSON objects in the text, check if they look like tool calls
  // This catches: ```json{...}```, bare {...}, <tool_call>{...}</tool_call>
  const stripped = text
    .replace(/```(?:json)?/g, '')
    .replace(/```/g, '')
    .replace(/<\/?tool_call>/g, '');

  // Find all {...} blocks (greedy, handles nesting via bracket counting)
  let depth = 0;
  let start = -1;
  for (let i = 0; i < stripped.length; i++) {
    if (stripped[i] === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (stripped[i] === '}') {
      depth--;
      if (depth === 0 && start !== -1) {
        const candidate = stripped.slice(start, i + 1);
        if (!seen.has(candidate)) {
          seen.add(candidate);
          try {
            const parsed = JSON.parse(candidate) as { name?: string; arguments?: unknown };
            if (
              typeof parsed.name === 'string' &&
              validTools.has(parsed.name) &&
              typeof parsed.arguments === 'object' &&
              parsed.arguments !== null
            ) {
              results.push({ name: parsed.name, arguments: parsed.arguments as Record<string, unknown> });
            }
          } catch { /* not valid JSON */ }
        }
        start = -1;
      }
    }
  }
  return results;
}

function stripToolCallsFromText(text: string, calls: InlineToolCall[]): string {
  if (calls.length === 0) return text;
  let clean = text
    .replace(/```(?:json)?[\s\S]*?```/g, '')
    .replace(/<tool_call>[\s\S]*?<\/tool_call>/g, '');
  // Remove bare JSON blocks
  for (const call of calls) {
    try {
      const json = JSON.stringify(call);
      // Also try pretty-printed variants
      clean = clean.replace(json, '');
    } catch { /* ok */ }
  }
  // Remove any remaining standalone JSON-looking lines
  clean = clean.replace(/^\s*\{[\s\S]*?\}\s*$/gm, '').trim();
  return clean;
}

export class QueryEngine {
  private client: OpenAI;
  private config: ZenithConfig;
  private permissions: PermissionEngine;

  constructor(config: ZenithConfig) {
    this.config = config;
    this.permissions = new PermissionEngine(config);
    this.client = new OpenAI({ baseURL: config.ollamaBaseUrl, apiKey: 'ollama' });
  }

  async query(messages: Message[], systemPrompt: string, signal?: AbortSignal): Promise<QueryResult> {
    const history = [...messages] as OpenAI.Chat.ChatCompletionMessageParam[];
    let toolCallCount = 0;
    let finalResponse = '';

    // Detect investigation queries so we can nudge the model to read files
    // before answering, rather than just responding from a directory listing.
    const lastUserMsg = [...messages].reverse().find(m => m.role === 'user');
    const originalQuery = String(lastUserMsg?.content ?? '').toLowerCase();
    const isInvestigationQuery = /\b(what|explain|describe|understand|overview|summarize|tell me|about|find out|how does|how do|why|purpose|what'?s)\b/.test(originalQuery);
    const toolsUsed = new Set<string>();
    let nudgeSent = false;

    for (let iteration = 0; iteration < this.config.maxToolIterations; iteration++) {
      printAssistantPrefix();
      const spinner = createSpinner(iteration === 0 ? 'Thinking...' : 'Processing results...');

      let completion: OpenAI.Chat.ChatCompletion;
      try {
        completion = await this.client.chat.completions.create(
          {
            model: this.config.model,
            messages: [{ role: 'system', content: systemPrompt }, ...history],
            tools: TOOL_DEFINITIONS as OpenAI.Chat.ChatCompletionTool[],
            tool_choice: 'auto',
            max_tokens: this.config.maxTokens,
            temperature: this.config.temperature,
          },
          { signal }
        );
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

      // Path A: proper API tool calls
      if (llmMsg.tool_calls && llmMsg.tool_calls.length > 0) {
        history.push({ role: 'assistant', content: llmMsg.content ?? '', tool_calls: llmMsg.tool_calls });
        if (iteration === this.config.maxToolIterations - 1) { finalResponse = 'Maximum steps reached.'; break; }
        for (const tc of llmMsg.tool_calls) {
          let args: Record<string, unknown> = {};
          try { args = JSON.parse(tc.function.arguments) as Record<string, unknown>; } catch { /* ok */ }
          printToolCall(tc.function.name, tc.function.arguments);
          const allowed = await this.permissions.check(tc.function.name, getDetail(tc.function.name, args));
          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied.' }
            : await executeTool(tc.function.name, args, this.config.projectPath);
          printToolResult(result.success, result.error ?? result.output);
          toolResultBuffer.store(tc.function.name, result.success, result.error ?? result.output);
          toolsUsed.add(tc.function.name);
          toolCallCount++;
          history.push({ role: 'tool', tool_call_id: tc.id, content: result.success ? result.output : `ERROR: ${result.error}\n${result.output}` });
        }
        continue;
      }

      // Path B: inline tool calls in text
      const textContent = llmMsg.content ?? '';
      const inlineCalls = extractToolCalls(textContent);

      if (inlineCalls.length > 0) {
        if (iteration === this.config.maxToolIterations - 1) { finalResponse = 'Maximum steps reached.'; break; }
        const cleanText = stripToolCallsFromText(textContent, inlineCalls);
        history.push({ role: 'assistant', content: cleanText || '' });
        for (const call of inlineCalls) {
          printToolCall(call.name, JSON.stringify(call.arguments));
          const allowed = await this.permissions.check(call.name, getDetail(call.name, call.arguments));
          const result: ToolResult = !allowed
            ? { success: false, output: '', error: 'Permission denied.' }
            : await executeTool(call.name, call.arguments, this.config.projectPath);
          printToolResult(result.success, result.error ?? result.output);
          toolResultBuffer.store(call.name, result.success, result.error ?? result.output);
          toolsUsed.add(call.name);
          toolCallCount++;
          history.push({ role: 'user', content: `[Result of ${call.name}]:\n${result.success ? result.output : `ERROR: ${result.error}\n${result.output}`}` });
        }
        continue;
      }

      // Path C: final answer
      // Before accepting: check if the model listed a directory but never read any
      // files, and the user was clearly asking an investigation question.
      // If so, inject a one-time nudge and force another iteration.
      const listedButNotRead =
        toolsUsed.has('list_dir') &&
        !toolsUsed.has('read_file') &&
        !toolsUsed.has('search_in_files') &&
        !toolsUsed.has('web_fetch');

      if (listedButNotRead && isInvestigationQuery && !nudgeSent && iteration < this.config.maxToolIterations - 2) {
        nudgeSent = true;
        history.push({ role: 'assistant', content: textContent });
        history.push({
          role: 'user',
          content: '[System: You listed the directory but have not read any files yet. Please read the relevant files — at minimum README.md and the main entry point — before giving your final answer.]',
        });
        printInfo(dim('→ Prompting to read files before answering…'));
        continue;
      }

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
        base.tool_calls = h.tool_calls.map(tc => ({ id: tc.id, type: 'function' as const, function: { name: tc.function.name, arguments: tc.function.arguments } }));
      }
      if ('tool_call_id' in h && h.tool_call_id) base.tool_call_id = h.tool_call_id;
      return base;
    });

    return { response: finalResponse, messages: resultMessages, toolCallCount };
  }

  async extractText(prompt: string, maxTokens = 600): Promise<string> {
    try {
      const resp = await this.client.chat.completions.create({
        model: this.config.model, messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens, temperature: 0.3,
      });
      return resp.choices[0]?.message?.content ?? '';
    } catch { return ''; }
  }

  async testConnection(): Promise<{ ok: boolean; error?: string }> {
    try {
      const resp = await this.client.chat.completions.create({
        model: this.config.model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 5,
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
