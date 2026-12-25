import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export interface CliResult {
  stdout: string;
  stderr: string;
  /** Exit code of the process; `null` exits (killed by a signal) are reported as 1. */
  exitCode: number;
}

export interface RunCliOptions {
  /** Written to the child's stdin, which is then closed. Omit to give the child no stdin. */
  stdin?: string;
  /**
   * Run the child in a fresh empty directory instead of the current one. The
   * prompt already carries the code under review, so the CLI has no reason to
   * sit inside the reviewed repository, where it would pick up that
   * repository's project settings and be able to read its files.
   */
  isolatedCwd?: boolean;
}

export type CliRunner = (bin: string, args: string[], options?: RunCliOptions) => Promise<CliResult>;

/**
 * Strip control characters that could be misinterpreted by the CLI binary
 * when passed as a command-line argument (NUL would make spawn throw).
 */
export function sanitizeCliArg(value: string): string {
  // Remove null bytes and other control characters except common whitespace
  return value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

/**
 * Validate that the binary path is safe to execute:
 * - Must be a non-empty string
 * - Must not contain shell metacharacters
 * - If it is an absolute path, it must exist on disk
 */
export function validateBinaryPath(bin: string): void {
  if (!bin || typeof bin !== 'string') {
    throw new Error('CLI binary path must be a non-empty string');
  }
  // Disallow shell metacharacters and path traversal
  if (/[;&|`$(){}\[\]<>!#\\"'\s]/.test(bin)) {
    throw new Error(`CLI binary path contains disallowed characters: ${bin}`);
  }
  // If absolute path, verify it exists
  if (bin.startsWith('/') && !existsSync(bin)) {
    throw new Error(`CLI binary not found at path: ${bin}`);
  }
}

/** Last `max` characters of the most useful output stream, for error messages. */
export function cliFailureDetail(result: CliResult, max = 500): string {
  const text = (result.stderr.trim() || result.stdout.trim() || '(no output)');
  return text.length > max ? `…${text.slice(-max)}` : text;
}

/**
 * Spawn a model CLI without a shell and collect its output. Resolves for any
 * exit code — callers decide what a non-zero exit means. Rejects only when the
 * process cannot be started (binary missing, not executable).
 */
export const runCli: CliRunner = async (bin, args, options = {}) => {
  validateBinaryPath(bin);
  // A relative path with a directory part is relative to where the user ran
  // us, not to the scratch directory the child starts in.
  const command = !isAbsolute(bin) && bin.includes('/') ? resolve(bin) : bin;
  const cwd = options.isolatedCwd ? await mkdtemp(join(tmpdir(), 'secure-review-cli-')) : undefined;
  try {
    return await new Promise<CliResult>((resolvePromise, rejectPromise) => {
      const child = spawn(command, args, {
        stdio: [options.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
        ...(cwd ? { cwd } : {}),
      });
      let stdout = '';
      let stderr = '';
      child.stdout?.on('data', (d: Buffer) => {
        stdout += d.toString('utf8');
      });
      child.stderr?.on('data', (d: Buffer) => {
        stderr += d.toString('utf8');
      });
      child.on('error', (err: NodeJS.ErrnoException) => {
        rejectPromise(
          err.code === 'ENOENT'
            ? new Error(`CLI binary "${bin}" not found — install it or point the *_CLI_BIN variable at it`)
            : err,
        );
      });
      child.on('close', (code) => resolvePromise({ stdout, stderr, exitCode: code ?? 1 }));
      if (options.stdin !== undefined && child.stdin) {
        // The child may exit before reading everything (bad flag, auth error).
        child.stdin.on('error', () => {});
        child.stdin.write(options.stdin);
        child.stdin.end();
      }
    });
  } finally {
    if (cwd) await rm(cwd, { recursive: true, force: true }).catch(() => {});
  }
};
