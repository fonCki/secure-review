import { estimateCost } from '../util/cost.js';
import { cliFailureDetail, runCli, sanitizeCliArg, type CliRunner } from './cli-runner.js';
import type { CompleteInput, CompleteOutput, ModelAdapter } from './types.js';

/**
 * Shells out to `gemini -p <prompt>` for local development. The gemini CLI
 * takes the prompt as the argument to -p (not stdin). Loading noise goes
 * to stderr; the model response goes to stdout.
 *
 * Local-dev only — the factory refuses this adapter inside GitHub Actions.
 *
 * Unlike the Claude adapter, this one cannot switch the CLI's tools off: the
 * gemini CLI has no flag for it, so they stay available to a model that is
 * reading untrusted code. See the README security notes.
 */
export class GoogleCLIAdapter implements ModelAdapter {
  readonly provider = 'google' as const;
  readonly mode = 'cli' as const;

  constructor(
    readonly model: string,
    private readonly binary: string = 'gemini',
    private readonly run: CliRunner = runCli,
  ) {}

  async complete(input: CompleteInput): Promise<CompleteOutput> {
    const started = Date.now();
    const sanitizedSystem = sanitizeCliArg(input.system);
    const sanitizedUser = sanitizeCliArg(input.user);
    const combined = `${sanitizedSystem}\n\n---\n\n${sanitizedUser}`;
    // gemini -p takes the prompt as a positional argument. Text output
    // goes to stdout; status/loading noise goes to stderr. No shell is
    // involved, and ARG_MAX on macOS is 256KB, which covers the 120KB
    // code-context cap.
    const args = ['-p', combined, '-m', this.model];
    const result = await this.run(this.binary, args);
    if (result.exitCode !== 0) {
      throw new Error(`CLI ${this.binary} exited ${result.exitCode}: ${cliFailureDetail(result)}`);
    }
    const text = result.stdout.trim();
    const inputTokens = Math.ceil(combined.length / 4);
    const outputTokens = Math.ceil(text.length / 4);
    return {
      text,
      usage: {
        inputTokens,
        outputTokens,
        costUSD: estimateCost(this.model, inputTokens, outputTokens),
      },
      durationMs: Date.now() - started,
      raw: result,
    };
  }
}
