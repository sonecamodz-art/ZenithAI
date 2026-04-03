// src/zenithMd.ts
// ZENITH.md loader — per-project instruction file.
//
// Inspired directly by Claude Code's CLAUDE.md system.
// The leak confirmed that CLAUDE.md is injected into the system prompt
// as authoritative project-level instructions that override defaults.
//
// How it works:
//   1. On startup, look for ZENITH.md in the current working directory
//   2. Walk up the directory tree looking for parent ZENITH.md files too
//   3. Inject all found files into the system prompt (child overrides parent)
//   4. If no ZENITH.md exists, offer to create one
//
// What to put in ZENITH.md:
//   - Tech stack and conventions for this project
//   - Commands to run tests, build, lint
//   - Files or directories to never touch
//   - Code style preferences
//   - Any context Zenith should always have

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { join, dirname, resolve } from 'path';

const ZENITH_MD_FILENAME = 'ZENITH.md';
const MAX_PARENT_LEVELS = 4; // Don't walk more than 4 levels up

// ─── Loader ───────────────────────────────────────────────────────────────────

export interface ZenithMdResult {
  content: string;
  sources: string[];
  found: boolean;
}

/**
 * Load ZENITH.md from the current directory and up to MAX_PARENT_LEVELS parents.
 * Child files take precedence — their content appears last in the injected section.
 */
export function loadZenithMd(startDir: string): ZenithMdResult {
  const found: Array<{ path: string; content: string }> = [];
  let current = resolve(startDir);

  for (let level = 0; level <= MAX_PARENT_LEVELS; level++) {
    const candidate = join(current, ZENITH_MD_FILENAME);

    if (existsSync(candidate)) {
      try {
        const content = readFileSync(candidate, 'utf-8').trim();
        if (content.length > 0) {
          found.push({ path: candidate, content });
        }
      } catch {
        // Skip unreadable files
      }
    }

    const parent = dirname(current);
    if (parent === current) break; // Reached filesystem root
    current = parent;
  }

  if (found.length === 0) {
    return { content: '', sources: [], found: false };
  }

  // Reverse so parent files come first, child (most specific) comes last
  const ordered = found.reverse();
  const sources = ordered.map(f => f.path);

  // Merge: separate sections with a header indicating the source
  const sections = ordered.map(({ path, content }) => {
    const relPath = path.replace(startDir + '/', '').replace(startDir, '.');
    return `<!-- From: ${relPath} -->\n${content}`;
  });

  return {
    content: sections.join('\n\n---\n\n'),
    sources,
    found: true,
  };
}

/**
 * Format the ZENITH.md content for injection into the system prompt.
 */
export function formatZenithMdSection(result: ZenithMdResult): string {
  if (!result.found) return '';

  const sourceNote =
    result.sources.length === 1
      ? `(${result.sources[0]})`
      : `(${result.sources.length} files)`;

  return `## Project Instructions ${sourceNote}

${result.content}

---
`;
}

// ─── Scaffold Generator ───────────────────────────────────────────────────────

/**
 * Create a starter ZENITH.md in the given directory.
 * Called when user runs /init or when no ZENITH.md is found.
 */
export function createStarterZenithMd(dir: string): string {
  const path = join(dir, ZENITH_MD_FILENAME);

  const content = `# ZENITH.md — Project Instructions

> This file is automatically loaded by Zenith. Put anything you want Zenith to
> always know about this project here. It's like a README for your AI assistant.

## Project Overview
<!-- What is this project? -->

## Tech Stack
<!-- e.g. TypeScript, React, Postgres, Docker -->

## Key Commands
\`\`\`bash
# Run tests
npm test

# Build
npm run build

# Lint
npm run lint
\`\`\`

## Code Conventions
<!-- e.g. "Use functional components", "No default exports", "Prefer named exports" -->

## Important Files
<!-- Point Zenith to files it should read first when helping with tasks -->
<!-- e.g. src/types.ts — all shared types -->
<!--     src/db/schema.ts — database schema -->

## Never Touch
<!-- Files or directories Zenith should never modify -->
<!-- e.g. dist/, .env, any generated files -->

## Notes
<!-- Anything else Zenith should know -->
`;

  writeFileSync(path, content, 'utf-8');
  return path;
}
