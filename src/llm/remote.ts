// Calls the deployed backend when amplify_outputs.json exists (written by
// `npx ampx sandbox` or the Amplify build). Before deployment the app falls
// back to the paste-in linking step.
import type { FoundMention } from '../engine/mentions';

const outputs = import.meta.glob('../../amplify_outputs.json', { eager: true, import: 'default' });
const config = Object.values(outputs)[0] as { custom?: { linkClaimsUrl?: string } } | undefined;
const url = config?.custom?.linkClaimsUrl;

export const hasBackend = Boolean(url);

export interface RemoteResult { claims: unknown; error?: string }

export async function linkRemote(mentions: FoundMention[]): Promise<RemoteResult> {
  if (!url) throw new Error('No backend deployed');
  const slim = mentions.map(({ id, page, raw, context }) => ({ id, page, raw, context }));
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mentions: slim }) });
  } catch {
    return { claims: { claims: [] }, error: 'Could not reach the checker. Check your connection and try again.' };
  }
  const body = (await res.json().catch(() => null)) as { claims?: unknown[]; error?: string } | null;
  return { claims: { claims: body?.claims ?? [] }, error: body?.error ?? (res.ok ? undefined : `HTTP ${res.status}`) };
}
