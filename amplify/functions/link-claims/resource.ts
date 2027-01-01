import { defineFunction, secret } from '@aws-amplify/backend';

// One Lambda that asks Claude which numbers belong together.
// PROVIDER=bedrock uses the function's IAM role; PROVIDER=anthropic uses a key
// kept as an Amplify secret (`npx ampx sandbox secret set ANTHROPIC_API_KEY`).
export const linkClaims = defineFunction({
  name: 'link-claims',
  entry: './handler.ts',
  timeoutSeconds: 120,
  memoryMB: 512,
  environment: {
    PROVIDER: process.env.RECOUNT_PROVIDER ?? 'bedrock',
    BEDROCK_MODEL: 'global.anthropic.claude-opus-5-6',
    ANTHROPIC_MODEL: 'claude-opus-5-6',
    ...(process.env.RECOUNT_PROVIDER === 'anthropic' ? { ANTHROPIC_API_KEY: secret('ANTHROPIC_API_KEY') } : {}),
  },
});
