import { z } from 'zod';
import { estimateCost } from '../util/cost.js';
import { log } from '../util/logger.js';
import { cliFailureDetail, runCli, sanitizeCliArg, type CliResult, type CliRunner } from './cli-runner.js';
import type { CompleteInput, CompleteOutput, ModelAdapter } from './types.js';

/**
 * Flags that take the CLI's agent abilities away for a review call. The model
 * is reading untrusted code that may carry instructions aimed at it; with no
 * tools and no MCP servers it can only answer in text.
 *   --tools ""                 no built-in tools (Bash, Read, Edit, WebFetch, ...)
 *   --strict-mcp-config        ignore every MCP server configured on the machine
 *   --disable-slash-commands   no skills or custom commands
 */
const RESTRICT_FLAGS = ['--tools', '', '--strict-mcp-config', '--disable-slash-commands'] as const;

/**
 * Shells out to `claude -p` for local development. Uses the CLI's
 * `--output-format json` to capture the answer and usage data. Local-dev only:
 * the factory refuses this adapter inside GitHub Actions runners.
 */
export class AnthropicCLIAdapter implements ModelAdapter {
  readonly provider = 'anthropic' as const;
  readonly mode = 'cli' as const;
  /** Set once a run shows this CLI is too old for RESTRICT_FLAGS. */
  private restricted = true;
  /** Set once a run shows `--bare` cannot authenticate on this machine. */
  private bare = true;

  constructor(
    readonly model: string,
    private readonly binary: string = 'claude',
    private readonly run: CliRunner = runCli,
  ) {}

  async complete(input: CompleteInput): Promise<CompleteOutput> {
    const started = Date.now();
    const system = sanitizeCliArg(input.system);

    // At most three attempts: as configured, then once for each of the two
    // downgrades below. Anything else fails straight away.
    let outcome = await this.invoke(system, input.user);
    for (let i = 0; i < 2 && outcome.error !== undefined; i += 1) {
      if (this.restricted && /unknown option/i.test(outcome.error)) {
        this.restricted = false;
        log.warn(
          `${this.binary} does not accept the flags that switch its tools off; running it with tools enabled. Update Claude Code to restore the restriction.`,
        );
      } else if (this.bare && /not logged in|\/login/i.test(outcome.error)) {
        // `--bare` only authenticates with ANTHROPIC_API_KEY. Without one,
        // fall back to the CLI's own login (subscription).
        this.bare = false;
        log.debug(`${this.binary} --bare is not logged in; retrying with the CLI's own login`);
      } else {
        break;
      }
      outcome = await this.invoke(system, input.user);
    }
    if (outcome.error !== undefined) {
      throw new Error(`CLI ${this.binary} failed: ${outcome.error}`);
    }

    const { result } = outcome;
    let text = result.stdout;
    let inputTokens = 0;
    let outputTokens = 0;
    let costFromCli: number | undefined;
    const entry = outcome.entry;
    if (entry) {
      if (entry.result) text = entry.result;
      inputTokens = entry.usage?.input_tokens ?? 0;
      outputTokens = entry.usage?.output_tokens ?? 0;
      costFromCli = entry.total_cost_usd;
    } else {
      // Not JSON — treat raw stdout as text, estimate cost from length
      inputTokens = Math.ceil(input.user.length / 4);
      outputTokens = Math.ceil(text.length / 4);
    }
    return {
      text,
      usage: {
        inputTokens,
        outputTokens,
        costUSD: costFromCli ?? estimateCost(this.model, inputTokens, outputTokens),
      },
      durationMs: Date.now() - started,
      raw: result,
    };
  }

  private buildArgs(system: string): string[] {
    // --bare strips Claude Code's own context (hooks, CLAUDE.md, plugins) and
    // --system-prompt replaces the default coder prompt with the reviewer
    // instructions, so the model answers with the JSON we ask for. The user
    // prompt goes on stdin.
    return [
      '-p',
      ...(this.bare ? ['--bare'] : []),
      ...(this.restricted ? RESTRICT_FLAGS : []),
      '--system-prompt',
      system,
      '--output-format',
      'json',
      '--model',
      this.model,
    ];
  }

  private async invoke(
    system: string,
    user: string,
  ): Promise<{ result: CliResult; entry: CliResultEntry | null; error?: string }> {
    const result = await this.run(this.binary, this.buildArgs(system), { stdin: user, isolatedCwd: true });
    let entry: CliResultEntry | null = null;
    try {
      entry = parseCliOutput(JSON.parse(result.stdout) as unknown);
    } catch {
      entry = null;
    }
    // The CLI reports API and login problems as a result entry with
    // `is_error: true`; its text is the message worth showing.
    if (result.exitCode !== 0 || entry?.is_error === true) {
      const detail = entry?.is_error === true && entry.result ? entry.result : cliFailureDetail(result);
      return { result, entry, error: `exited ${result.exitCode}: ${detail}` };
    }
    return { result, entry };
  }
}

const CliUsageSchema = z.object({
  input_tokens: z.number().optional(),
  output_tokens: z.number().optional(),
});

const CliResultEntrySchema = z.object({
  type: z.string().optional(),
  result: z.string().optional(),
  is_error: z.boolean().optional(),
  total_cost_usd: z.number().optional(),
  usage: CliUsageSchema.optional(),
});

type CliResultEntry = z.infer<typeof CliResultEntrySchema>;

function parseCliOutput(parsed: unknown): CliResultEntry | null {
  if (Array.isArray(parsed)) {
    const entry = (parsed as unknown[]).find(
      (e) => typeof e === 'object' && e !== null && (e as Record<string, unknown>)['type'] === 'result',
    );
    if (entry === undefined) return null;
    return CliResultEntrySchema.parse(entry);
  }
  if (typeof parsed === 'object' && parsed !== null) {
    return CliResultEntrySchema.parse(parsed);
  }
  return null;
}
