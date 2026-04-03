// src/types.ts
// Central type definitions for Zenith
// Modeled after the Claude Code leaked architecture

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export interface Message {
  role: MessageRole;
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: {
      type: 'object';
      properties: Record<string, unknown>;
      required: string[];
    };
  };
}

export interface ToolResult {
  success: boolean;
  output: string;
  error?: string;
}

// ─── Permission System ───────────────────────────────────────────────────────

export type PermissionLevel = 'allow' | 'ask' | 'deny';

export interface PermissionRule {
  pattern: RegExp;
  level: PermissionLevel;
  reason: string;
}

// ─── Config ──────────────────────────────────────────────────────────────────

export interface ZenithPermissions {
  bash: PermissionLevel;
  fileWrite: PermissionLevel;
  fileRead: PermissionLevel;
  webFetch: PermissionLevel;
}

export interface ZenithConfig {
  model: string;
  ollamaBaseUrl: string;
  maxTokens: number;
  temperature: number;
  projectName: string;
  projectPath: string;
  memoryMaxLines: number;
  memoryMaxCharsPerLine: number;
  sessionLogging: boolean;
  permissions: ZenithPermissions;
  maxToolIterations: number;
  contextWindowMessages: number;
}

// ─── Memory System ───────────────────────────────────────────────────────────
// Three-layer architecture based on leaked Claude Code memory design

export interface MemoryLayer {
  /** Layer 1: MEMORY.md — always loaded, lightweight index (~150 chars/line) */
  index: string;
  /** Layer 2: Topic files — loaded on-demand based on context relevance */
  topics: Record<string, string>;
  /** Layer 3: Session excerpts — selectively searched (not always loaded) */
  sessionExcerpts?: string[];
}

export interface MemoryEntry {
  content: string;
  topic?: string;       // Optional topic file to write to
  timestamp: string;
}

// ─── Session Logging ─────────────────────────────────────────────────────────

export interface SessionEntry {
  timestamp: string;
  role: string;
  content: string;
  tool_name?: string;
  tool_result?: boolean;
}

// ─── Dream Engine ────────────────────────────────────────────────────────────
// Background memory consolidation — based on Claude Code's autoDream

export interface DreamResult {
  merged: number;
  contradictionsResolved: number;
  newEntries: string[];
  topicsUpdated: string[];
}

// ─── Query Engine ────────────────────────────────────────────────────────────

export interface QueryResult {
  response: string;
  messages: Message[];
  toolCallCount: number;
}
