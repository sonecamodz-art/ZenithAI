#!/usr/bin/env node
// bin/zenith.js
// Global entry point — run `zenith` from any directory.
// Installed via: npm install -g (from zenith root)
// Or linked via: npm link

import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

// Try to load tsx for direct TypeScript execution
// Falls back to compiled JS if tsx is not available
async function run() {
  const srcIndex = join(__dirname, '..', 'src', 'index.ts');
  const distIndex = join(__dirname, '..', 'dist', 'index.js');

  // Check if tsx is available
  try {
    const { execFileSync } = require('child_process');
    const tsxPath = join(__dirname, '..', 'node_modules', '.bin', 'tsx');
    execFileSync(tsxPath, [srcIndex], {
      stdio: 'inherit',
      env: process.env,
    });
  } catch (e) {
    // tsx failed or not found — try compiled dist
    try {
      await import(distIndex);
    } catch {
      console.error('[zenith] Could not start. Run `npm install` in the zenith directory first.');
      console.error(`  Expected: ${srcIndex}`);
      process.exit(1);
    }
  }
}

run().catch(console.error);
