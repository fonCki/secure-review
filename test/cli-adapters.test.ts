import { describe, expect, it } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { AnthropicCLIAdapter } from '../src/adapters/anthropic-cli.js';
import { GoogleCLIAdapter } from '../src/adapters/google-cli.js';
import { runCli, type CliResult, type CliRunner, type RunCliOptions } from '../src/adapters/cli-runner.js';

interface Call {
  bin: string;
  args: string[];
  options?: RunCliOptions;
}

/** A runner that records its calls and answers from a queue. */
function fakeRunner(answers: CliResult[]): { run: CliRunner; calls: Call[] } {
  const calls: Call[] = [];
  const run: CliRunner = async (bin, args, options) => {
    calls.push({ bin, args, options });
    const next = answers.shift();
    if (!next) throw new Error('fake runner: no answer queued');
    return next;
  };
  return { run, calls };
}

const ok = (text: string): CliResult => ({
  stdout: JSON.stringify({
    type: 'result',
    result: text,
    usage: { input_tokens: 10, output_tokens: 5 },
    total_cost_usd: 0.002,
  }),
  stderr: '',
  exitCode: 0,
});

describe('AnthropicCLIAdapter', () => {
  it('switches the CLI tools off and keeps it out of the reviewed directory', async () => {
    const { run, calls } = fakeRunner([ok('{"findings":[]}')]);
    const adapter = new AnthropicCLIAdapter('claude-x', 'claude', run);

    const out = await adapter.complete({ system: 'SYS', user: 'USER' });

    expect(out.text).toBe('{"findings":[]}');
    expect(out.usage).toEqual({ inputTokens: 10, outputTokens: 5, costUSD: 0.002 });
    const { args, options } = calls[0]!;
    // `--tools ""` = no built-in tools at all.
    expect(args[args.indexOf('--tools') + 1]).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(args).toContain('--disable-slash-commands');
    expect(args).toContain('--bare');
    expect(args[args.indexOf('--system-prompt') + 1]).toBe('SYS');
    expect(options).toEqual({ stdin: 'USER', isolatedCwd: true });
  });

  it('falls back to the CLI login when --bare is not logged in', async () => {
    const notLoggedIn: CliResult = {
      stdout: JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' }),
      stderr: '',
      exitCode: 1,
    };
    const { run, calls } = fakeRunner([notLoggedIn, ok('A'), ok('B')]);
    const adapter = new AnthropicCLIAdapter('claude-x', 'claude', run);

    expect((await adapter.complete({ system: 's', user: 'u' })).text).toBe('A');
    expect(calls).toHaveLength(2);
    expect(calls[0]!.args).toContain('--bare');
    expect(calls[1]!.args).not.toContain('--bare');
    // The restriction survives the fallback.
    expect(calls[1]!.args).toContain('--tools');

    // The adapter remembers: the next call does not try --bare again.
    expect((await adapter.complete({ system: 's', user: 'u' })).text).toBe('B');
    expect(calls).toHaveLength(3);
    expect(calls[2]!.args).not.toContain('--bare');
  });

  it('still works with a CLI too old for the restriction flags', async () => {
    const unknown: CliResult = { stdout: '', stderr: "error: unknown option '--tools'\n", exitCode: 1 };
    const { run, calls } = fakeRunner([unknown, ok('A')]);
    const adapter = new AnthropicCLIAdapter('claude-x', 'claude', run);

    expect((await adapter.complete({ system: 's', user: 'u' })).text).toBe('A');
    expect(calls[1]!.args).not.toContain('--tools');
    expect(calls[1]!.args).not.toContain('--strict-mcp-config');
    expect(calls[1]!.args).toContain('--bare');
  });

  it('reports the message of an is_error result instead of the raw JSON', async () => {
    const failed: CliResult = {
      stdout: JSON.stringify({ type: 'result', is_error: true, result: 'Credit balance is too low', usage: {} }),
      stderr: '',
      exitCode: 1,
    };
    const { run, calls } = fakeRunner([failed]);
    const adapter = new AnthropicCLIAdapter('claude-x', 'claude', run);

    await expect(adapter.complete({ system: 's', user: 'u' })).rejects.toThrow(
      /^CLI claude failed: exited 1: Credit balance is too low$/,
    );
    expect(calls).toHaveLength(1);
  });

  it('treats an is_error result as a failure even when the exit code is 0', async () => {
    const failed: CliResult = {
      stdout: JSON.stringify({ type: 'result', is_error: true, result: 'overloaded' }),
      stderr: '',
      exitCode: 0,
    };
    const adapter = new AnthropicCLIAdapter('claude-x', 'claude', fakeRunner([failed]).run);
    await expect(adapter.complete({ system: 's', user: 'u' })).rejects.toThrow(/overloaded/);
  });
});

describe('GoogleCLIAdapter', () => {
  it('passes the prompt as an argument and returns stdout', async () => {
    const { run, calls } = fakeRunner([{ stdout: ' {"findings":[]} \n', stderr: 'Loading...', exitCode: 0 }]);
    const adapter = new GoogleCLIAdapter('gemini-x', 'gemini', run);

    const out = await adapter.complete({ system: 'SYS', user: 'USER' });

    expect(out.text).toBe('{"findings":[]}');
    expect(calls[0]!.args).toEqual(['-p', 'SYS\n\n---\n\nUSER', '-m', 'gemini-x']);
  });

  it('reports the tail of stderr on a non-zero exit', async () => {
    const adapter = new GoogleCLIAdapter(
      'gemini-x',
      'gemini',
      fakeRunner([{ stdout: '', stderr: 'quota exceeded\n', exitCode: 2 }]).run,
    );
    await expect(adapter.complete({ system: 's', user: 'u' })).rejects.toThrow(
      'CLI gemini exited 2: quota exceeded',
    );
  });
});

describe('runCli', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sr-runcli-'));
  const script = join(dir, 'echo-cwd.js');
  writeFileSync(
    script,
    `#!/usr/bin/env node
let input = '';
process.stdin.on('data', (d) => (input += d));
process.stdin.on('end', () => {
  process.stdout.write(JSON.stringify({ cwd: process.cwd(), input, args: process.argv.slice(2) }));
  process.exit(Number(process.env.EXIT_WITH || 0));
});
`,
  );
  chmodSync(script, 0o755);

  it('runs the child in an empty scratch directory and removes it afterwards', async () => {
    const result = await runCli(script, ['--tools', '', 'x'], { stdin: 'hello', isolatedCwd: true });
    const seen = JSON.parse(result.stdout) as { cwd: string; input: string; args: string[] };
    expect(result.exitCode).toBe(0);
    expect(seen.input).toBe('hello');
    // An empty argument survives (no shell in between).
    expect(seen.args).toEqual(['--tools', '', 'x']);
    expect(realpathSync(seen.cwd.replace(/[^/]+$/, ''))).toBe(realpathSync(tmpdir()));
    expect(seen.cwd).not.toBe(process.cwd());
    expect(existsSync(seen.cwd)).toBe(false);
  });

  it('resolves a relative binary path against the caller directory, not the scratch one', async () => {
    const rel = relative(process.cwd(), script);
    const viaRelative = rel.startsWith('.') ? rel : `./${rel}`;
    const result = await runCli(viaRelative, [], { stdin: '', isolatedCwd: true });
    expect(result.exitCode).toBe(0);
  });

  it('resolves with the exit code instead of throwing on failure', async () => {
    process.env.EXIT_WITH = '3';
    try {
      const result = await runCli(script, [], { stdin: '' });
      expect(result.exitCode).toBe(3);
    } finally {
      delete process.env.EXIT_WITH;
    }
  });

  it('gives a readable error when the binary does not exist', async () => {
    await expect(runCli('definitely-not-a-real-binary-xyz', [])).rejects.toThrow(/not found/);
  });
});
