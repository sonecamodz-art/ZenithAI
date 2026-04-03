// src/config.ts
// Configuration management for Zenith
// Stores global config in ~/.zenith/config.json
// Per-project data lives in ~/.zenith/projects/<slug>/

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { homedir } from 'os';
import type { ZenithConfig } from './types.js';

// ─── Directory Resolution ────────────────────────────────────────────────────

export const ZENITH_HOME = join(homedir(), '.zenith');

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export function getProjectDir(projectName: string): string {
  return join(ZENITH_HOME, 'projects', slugify(projectName));
}

export function getMemoryDir(projectName: string): string {
  return join(getProjectDir(projectName), 'memory');
}

export function getSessionDir(projectName: string): string {
  return join(getProjectDir(projectName), 'sessions');
}

export function getConfigPath(): string {
  return join(ZENITH_HOME, 'config.json');
}

// ─── Defaults ────────────────────────────────────────────────────────────────

function deriveProjectName(cwd: string): string {
  return cwd.split('/').filter(Boolean).pop() || 'default';
}

export function getDefaultConfig(projectPath?: string): ZenithConfig {
  const cwd = projectPath || process.cwd();
  return {
    model: 'qwen2.5-coder:14b-instruct-q4_K_M',
    ollamaBaseUrl: 'http://localhost:11434/v1',
    maxTokens: 4096,
    temperature: 0.7,
    projectName: deriveProjectName(cwd),
    projectPath: cwd,
    memoryMaxLines: 200,
    memoryMaxCharsPerLine: 150,
    sessionLogging: true,
    permissions: {
      bash: 'ask',
      fileWrite: 'ask',
      fileRead: 'allow',
      webFetch: 'allow',
    },
    maxToolIterations: 25,
    contextWindowMessages: 30,
  };
}

// ─── Load / Save ─────────────────────────────────────────────────────────────

export function loadConfig(projectPath?: string): ZenithConfig {
  const cwd = projectPath || process.cwd();
  const defaults = getDefaultConfig(cwd);
  const configPath = getConfigPath();

  if (!existsSync(configPath)) {
    return defaults;
  }

  try {
    const saved = JSON.parse(readFileSync(configPath, 'utf-8')) as Partial<ZenithConfig>;
    return {
      ...defaults,
      ...saved,
      // Always derive project context from actual cwd, not saved config
      projectPath: cwd,
      projectName: deriveProjectName(cwd),
      permissions: { ...defaults.permissions, ...(saved.permissions || {}) },
    };
  } catch {
    console.warn('[config] Could not parse config.json, using defaults');
    return defaults;
  }
}

export function saveConfig(partial: Partial<ZenithConfig>): void {
  mkdirSync(ZENITH_HOME, { recursive: true });
  const configPath = getConfigPath();
  const existing = existsSync(configPath)
    ? (JSON.parse(readFileSync(configPath, 'utf-8')) as Partial<ZenithConfig>)
    : {};
  writeFileSync(configPath, JSON.stringify({ ...existing, ...partial }, null, 2), 'utf-8');
}

// ─── Directory Bootstrap ─────────────────────────────────────────────────────

export function ensureDirectories(config: ZenithConfig): void {
  const dirs = [
    ZENITH_HOME,
    getProjectDir(config.projectName),
    getMemoryDir(config.projectName),
    getSessionDir(config.projectName),
  ];
  for (const dir of dirs) {
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }
}
