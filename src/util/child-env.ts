/**
 * Environment for child processes that run against the scanned repository
 * (semgrep, eslint, npm audit). These tools read repository-controlled
 * configuration: an ESLint flat config is plain JavaScript, and an `.npmrc`
 * can interpolate any environment variable into a registry auth header. None
 * of them need the provider keys or the GitHub token, so they do not get them.
 */
const SECRET_ENV_KEYS = [
  'ANTHROPIC_API_KEY',
  'OPENAI_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_API_KEY',
  'GITHUB_TOKEN',
  'GH_TOKEN',
] as const;

export function scrubbedEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...source };
  for (const key of SECRET_ENV_KEYS) delete env[key];
  return env;
}
