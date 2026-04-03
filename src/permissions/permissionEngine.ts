// src/permissions/permissionEngine.ts
// Permission system for Zenith.
//
// Inspired by Claude Code's leaked 4-tier permission model and bashSecurity.ts
// which contained 23 numbered security checks gating every shell command.
//
// Tiers:
//   DENY  — Never execute, regardless of user request
//   ASK   — Always prompt user before executing
//   ALLOW — Execute without prompting (safe read-only ops)
//   SESSION_APPROVED — User already approved this session

import * as readline from 'readline';
import type { PermissionLevel, ZenithConfig } from '../types.js';
import { printPermissionRequest, printToolDenied, c } from '../ui/renderer.js';

// ─── Security Rules ───────────────────────────────────────────────────────────

// DENY: Commands that should never execute, no matter what
const BASH_DENY: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /rm\s+-[rf]+\s+\/(?!\S)/, reason: 'rm -rf / (filesystem wipe)' },
  { pattern: /rm\s+-[rf]+\s+~\/?\s*$/, reason: 'rm -rf ~ (home directory wipe)' },
  { pattern: /:\(\)\s*\{\s*:\s*\|\s*:&\s*\}/, reason: 'Fork bomb detected' },
  { pattern: /mkfs\.(ext|fat|ntfs|btrfs|xfs)/, reason: 'Filesystem format command' },
  { pattern: /dd\s+.*of=\/dev\/(sd[a-z]|hd[a-z]|nvme\d+n\d+)\b/, reason: 'Direct disk write (dd)' },
  { pattern: />\s*\/dev\/(sd[a-z]|hd[a-z]|nvme\d+n\d+)\b/, reason: 'Redirect to raw disk device' },
  { pattern: /shred\s+.*\/dev\//, reason: 'shred on device' },
  { pattern: /wipefs/, reason: 'wipefs (filesystem signature wipe)' },
  { pattern: /hdparm\s+.*--destructive/, reason: 'hdparm destructive mode' },
  { pattern: /chmod\s+-R\s+[0-7]*7[0-7][0-7]\s+\/(?!\S)/, reason: 'chmod 777 on root' },
];

// ASK: Commands that need explicit user approval
const BASH_ASK: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\bsudo\b/, reason: 'sudo (elevated privileges)' },
  { pattern: /\brm\s+(-[rf]+\s+)?[^-]/, reason: 'File deletion (rm)' },
  { pattern: /\bdd\b/, reason: 'dd (raw copy)' },
  { pattern: /curl[^|]*\|\s*(ba)?sh/, reason: 'curl-pipe-bash (remote code execution)' },
  { pattern: /wget[^|]*\|\s*(ba)?sh/, reason: 'wget-pipe-bash (remote code execution)' },
  { pattern: /\bchmod\s+-R\b/, reason: 'Recursive chmod' },
  { pattern: /\bchown\s+-R\b/, reason: 'Recursive chown' },
  { pattern: /\bpkill\b|\bkillall\b/, reason: 'Process termination' },
  { pattern: /\bsystemctl\s+(stop|disable|mask|kill)\b/, reason: 'Stopping system services' },
  { pattern: /\biptables\b|\bnftables\b/, reason: 'Firewall modification' },
  { pattern: /\bcrontab\b/, reason: 'Cron job modification' },
  { pattern: /\buseradd\b|\buserdel\b|\busermod\b/, reason: 'User account modification' },
  { pattern: /\bgroupadd\b|\bgroupdel\b|\bgroupmod\b/, reason: 'Group modification' },
  { pattern: /\bpasswd\b/, reason: 'Password change' },
  { pattern: /\bgit\s+push\s+.*--force\b/, reason: 'Force push to git remote' },
  { pattern: /\bgit\s+reset\s+--hard\b/, reason: 'Git hard reset' },
  { pattern: /\bgit\s+clean\s+-[^-]*f/, reason: 'Git clean (delete untracked files)' },
  { pattern: /\bnpm\s+publish\b/, reason: 'npm publish' },
  { pattern: /\bnpm\s+install\s+-g\b/, reason: 'Global npm install' },
  { pattern: /\bpip\s+install\b/, reason: 'pip install' },
  { pattern: /\bbrew\s+install\b/, reason: 'Homebrew install' },
  { pattern: /\bapt(-get)?\s+install\b|\byum\s+install\b|\bdnf\s+install\b/, reason: 'System package install' },
  { pattern: /\bdocker\s+rm\b|\bdocker\s+rmi\b/, reason: 'Docker resource deletion' },
];

// System directories — never write here
const SYSTEM_WRITE_DENY = [
  '/etc/', '/bin/', '/sbin/', '/usr/bin/', '/usr/sbin/',
  '/boot/', '/proc/', '/sys/', '/dev/', '/lib/', '/lib64/',
];

// ─── PermissionEngine ─────────────────────────────────────────────────────────

export class PermissionEngine {
  private config: ZenithConfig;
  /** Commands approved for the lifetime of this session */
  private sessionApprovedCommands = new Set<string>();

  constructor(config: ZenithConfig) {
    this.config = config;
  }

  // ── Bash Security ──────────────────────────────────────────────────────────

  checkBash(command: string): { level: PermissionLevel; reason: string } {
    // Check hard denies
    for (const rule of BASH_DENY) {
      if (rule.pattern.test(command)) {
        return { level: 'deny', reason: rule.reason };
      }
    }

    // Check session approvals
    if (this.sessionApprovedCommands.has(command)) {
      return { level: 'allow', reason: 'Session-approved' };
    }

    // Check ask patterns
    for (const rule of BASH_ASK) {
      if (rule.pattern.test(command)) {
        return { level: 'ask', reason: rule.reason };
      }
    }

    // Fall back to configured default
    return { level: this.config.permissions.bash, reason: 'Default bash policy' };
  }

  // ── File Write Security ────────────────────────────────────────────────────

  checkFileWrite(filePath: string): { level: PermissionLevel; reason: string } {
    const resolved = filePath.startsWith('/')
      ? filePath
      : `${process.cwd()}/${filePath}`;

    for (const sysPath of SYSTEM_WRITE_DENY) {
      if (resolved.startsWith(sysPath)) {
        return { level: 'deny', reason: `Cannot write to system directory: ${sysPath}` };
      }
    }

    // Also deny writing to ~/.zenith internal files directly
    // (Zenith manages those itself)
    if (resolved.includes('/.zenith/') && !resolved.includes('/projects/')) {
      return { level: 'deny', reason: 'Cannot write to Zenith internal config directly' };
    }

    return { level: this.config.permissions.fileWrite, reason: 'File write operation' };
  }

  // ── Main Permission Gate ───────────────────────────────────────────────────

  /**
   * Check permission for a tool call.
   * Returns true if the action should proceed, false if blocked/denied.
   */
  async check(toolName: string, detail: string): Promise<boolean> {
    // Read operations are always allowed
    if (toolName === 'read_file' || toolName === 'list_dir') {
      return true;
    }
    let level: PermissionLevel;
    let reason: string;

    if (toolName === 'bash') {
      ({ level, reason } = this.checkBash(detail));
    } else if (toolName === 'write_file' || toolName === 'edit_file') {
      ({ level, reason } = this.checkFileWrite(detail));
    } else if (toolName === 'web_fetch' || toolName === 'web_search') {
      level = this.config.permissions.webFetch;
      reason = toolName === 'web_search' ? 'Web search' : 'Web fetch';
    } else {
      level = 'ask';
      reason = `Unknown tool: ${toolName}`;
    }

    if (level === 'deny') {
      printToolDenied(reason);
      return false;
    }

    if (level === 'allow') {
      return true;
    }

    // 'ask' — prompt user
    return this.promptUser(toolName, detail, reason);
  }

  // ── User Prompt ────────────────────────────────────────────────────────────

  private async promptUser(
    toolName: string,
    detail: string,
    reason: string
  ): Promise<boolean> {
    printPermissionRequest(toolName, detail);
    console.log(`     Reason:  ${c('dim', reason)}`);

    return new Promise((resolve) => {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

      rl.question('', (answer) => {
        rl.close();
        const ans = answer.trim().toLowerCase();

        if (ans === 'always' || ans === 'a') {
          // Approve this specific command for the rest of the session
          this.sessionApprovedCommands.add(detail);
          console.log(`  ${c('green', '✓')}  Approved for this session`);
          resolve(true);
        } else if (ans === 'y' || ans === 'yes') {
          resolve(true);
        } else {
          console.log(`  ${c('yellow', '↩')}  Skipped`);
          resolve(false);
        }
      });
    });
  }

  // ── Session Approval Management ────────────────────────────────────────────

  clearSessionApprovals(): void {
    this.sessionApprovedCommands.clear();
  }

  getSessionApprovalCount(): number {
    return this.sessionApprovedCommands.size;
  }
}
