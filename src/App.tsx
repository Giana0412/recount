import { useMemo, useState } from 'react';
import './App.css';
import { findMentions, type FoundMention, type PageText } from './engine/mentions';
import { checkAll, type Finding, type Status } from './engine/check';
import { buildPrompt, validateClaims } from './llm/prompt';
import { SAMPLE_CLAIMS, SAMPLE_PAGES } from './sample';
import { hasBackend, linkRemote } from './llm/remote';

const LABEL: Record<Status, string> = {
  ok: 'Adds up', mismatch: 'Does not add up', magnitude: 'Off by a power of ten',
  'currency-mix': 'Mixed currencies', unreadable: 'Could not read',
};
const ORDER: Status[] = ['magnitude', 'mismatch', 'currency-mix', 'unreadable', 'ok'];

export default function App() {
  const [name, setName] = useState('');
  const [pages, setPages] = useState<PageText[] | null>(null);
  const [claimsJson, setClaimsJson] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const mentions: FoundMention[] = useMemo(() => (pages ? findMentions(pages) : []), [pages]);
  const findings: Finding[] = useMemo(() => {
    if (!claimsJson.trim()) return [];
    try {
      const claims = validateClaims(JSON.parse(claimsJson), mentions);
      return checkAll(claims, mentions).sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status));
    } catch { return []; }
  }, [claimsJson, mentions]);
  const notes = useMemo(() => {
    try { return new Map(validateClaims(JSON.parse(claimsJson), mentions).map(c => [c.id, c.note])); }
    catch { return new Map(); }
  }, [claimsJson, mentions]);
  const problems = findings.filter(f => f.status !== 'ok').length;

  async function onFile(f: File) {
    setError(''); setBusy(true); setClaimsJson(''); setName(f.name);
    try {
      const { extractPages } = await import('./pdf/extract');
      const pgs = await extractPages(await f.arrayBuffer());
      setPages(pgs);
      if (hasBackend) {
        const { findMentions } = await import('./engine/mentions');
        const res = await linkRemote(findMentions(pgs));
        if (res.error) setError(`Linking step: ${res.error}`);
        setClaimsJson(JSON.stringify(res.claims, null, 2));
      }
    } catch (e) {
      setError('Could not read that PDF. Is it a text PDF rather than a scan?'); setPages(null);
      console.error(e);
    } finally { setBusy(false); }
  }

  function loadSample() {
    setError(''); setName('Sample: Harbour Tea Co. FY2026 review');
    setPages(SAMPLE_PAGES); setClaimsJson(JSON.stringify(SAMPLE_CLAIMS, null, 2));
  }

  return (
    <main>
      <header>
        <h1>Recount</h1>
        <p className="lede">Drop in a deck. Recount finds the numbers that are meant to agree and does the arithmetic again,
          so a 60억 that should be 6억 is caught before the meeting.</p>
        <p className="fine">Your PDF is read inside this browser tab. Only the numbers and the line each sits in are sent for linking.</p>
      </header>

      <section className="drop">
        <label className="file">
          <input type="file" accept="application/pdf" onChange={e => e.target.files?.[0] && onFile(e.target.files[0])} />
          Choose a PDF
        </label>
        <button type="button" className="ghost" onClick={loadSample}>Try the sample deck</button>
        {busy && <span className="muted">{hasBackend ? 'Reading and checking…' : 'Reading…'}</span>}
        {error && <p className="error">{error}</p>}
      </section>

      {pages && (
        <section>
          <h2>{name}</h2>
          <p className="muted">{pages.length} pages · {mentions.length} numbers found</p>

          {findings.length > 0 && (
            <>
              <p className="summary">{problems === 0
                ? `All ${findings.length} checks add up.`
                : `${problems} of ${findings.length} checks need a look.`}</p>
              <ol className="findings">
                {findings.map(f => (
                  <li key={f.claimId} className={`f ${f.status}`}>
                    <div className="row">
                      <span className="badge">{LABEL[f.status]}</span>
                      <span className="pages">p. {f.pages.join(', ')}</span>
                    </div>
                    <p className="msg">{f.message}</p>
                    {notes.get(f.claimId) && <p className="note">“{notes.get(f.claimId)}”</p>}
                    {f.formula && <p className="formula">{f.kind}: {f.formula}</p>}
                  </li>
                ))}
              </ol>
            </>
          )}

          <details className="dev">
            <summary>{hasBackend ? 'Linking step (model output)' : 'Linking step (no backend: paste model output)'}</summary>
            <p className="muted">Copy the prompt, run it in any model with JSON output, paste the result below.</p>
            <button type="button" className="ghost" onClick={() => navigator.clipboard.writeText(buildPrompt(mentions))}>Copy prompt</button>
            <textarea rows={8} value={claimsJson} onChange={e => setClaimsJson(e.target.value)} placeholder='{"claims": [...]}' />
          </details>

          <details className="dev">
            <summary>Numbers found</summary>
            <table>
              <tbody>
                {mentions.map(m => (
                  <tr key={m.id}><td className="mono">{m.id}</td><td className="mono">{m.raw}</td><td>{m.context}</td></tr>
                ))}
              </tbody>
            </table>
          </details>
        </section>
      )}
    </main>
  );
}
