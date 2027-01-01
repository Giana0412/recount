# Recount

Recount checks the arithmetic in a slide deck before it goes in front of people.
Drop in a PDF. Recount finds every number, works out which numbers are supposed
to agree (a total and its parts, a growth rate and the two years it compares,
the same revenue figure on page 1 and page 9), and does the sums again.

It catches the mistakes that survive proofreading because each page looks fine
on its own: a segment table that adds to 47.9 under a total of 48.0 is fine, one
that adds to 51.4 is not; "up 20%" next to two numbers that give 17.1%; a
revenue line written as HKD 480M on the outlook page and HKD 48.0M everywhere
else; 60억 where the table says 6억.

## How it works

```
PDF ──(pdf.js, in your browser)──▶ text per page
    ──(code)──▶ every number gets an id: p3-n2 "HKD 48.0M"
    ──(Claude)──▶ which ids belong together, and how (sum, share, growth, same…)
    ──(code)──▶ recompute, compare within rounding, report
```

The model never writes a number. It returns ids only, and anything that
refers to an id that doesn't exist is dropped. Every recomputed value comes
from `src/engine/check.ts`, so a finding can always be traced back to a formula
and the pages it came from.

Tolerance follows what is printed: `9.6B` means anything from 9.55B to 9.65B, and
a sum allows the rounding of each part. When two values differ by exactly a
power of ten, Recount reports it as a slipped digit or unit rather than a plain
mismatch. Sums across different currencies are flagged before any arithmetic.

Numbers are read in English and Korean notation: `HKD 6B`, `$4.5bn`,
`9.6 billion`, `(250)`, `12.5%`, `60억 홍콩달러`, `3조 2천억`, `1억 5천만원`.

## Privacy

The PDF is read inside the browser tab and is never uploaded. The backend
receives only the list of numbers and the line each one sits in (capped at 600
numbers and 160 characters per line, flattened to plain text), and stores
nothing but a daily request counter.

## Evaluation

`evals/` holds 20 generated decks (10 English, 10 Korean) with known answers: 16
have one or two planted errors (20 in total: slipped digits, wrong totals, wrong
growth rates, wrong shares or margins, mixed currencies) and 4 are clean
controls. Every figure is computed from unrounded values and printed rounded,
so the checks have to allow for rounding the way a real deck needs them to.
A prediction only counts as a catch when it links the right numbers with the
right kind of relationship.

| Run | Planted errors caught | False alarms |
|---|---|---|
| Engine with the correct links (`npm run eval:gold`) | 20/20 | 0 |

This first row tests the checking code on its own. The full pipeline, with
Claude doing the linking, is scored the same way with
`npx tsx evals/score.ts <dir-of-model-outputs>`; each deck is also printed to
PDF and read back to make sure extraction gives the same ids.

## Run it

```sh
npm install
npm test            # 64 tests: parsing, checks, PDF round trip, eval set, backend
npm run dev         # http://localhost:5173 — "Try the sample deck" works offline
```

Without a backend the app shows a "paste model output" step, so the whole flow
can be tried by hand.

## Deploy (AWS Amplify Gen 2)

The backend is one Lambda (`amplify/functions/link-claims`) behind a Function
URL, which allows up to 120 seconds per request (an AppSync query would stop at
30). A small DynamoDB table counts requests: 100 a day in total and 15 per IP,
so a public demo can't run up a bill. It calls Claude Opus 5.6 in one of two
ways:

- `RECOUNT_PROVIDER=bedrock` (default): Amazon Bedrock, global inference
  profile `global.anthropic.claude-opus-5-6`, using the function's IAM role.
- `RECOUNT_PROVIDER=anthropic`: the Claude API, with the key stored as an
  Amplify secret: `npx ampx sandbox secret set ANTHROPIC_API_KEY`.

```sh
npx ampx sandbox --profile <your-profile>   # writes amplify_outputs.json
```

Then connect the repository in the Amplify console to host the front end, and
set `RECOUNT_ORIGINS` to the hosted domain to lock the endpoint's CORS to it.

## Layout

```
src/engine/    parse.ts (numbers) · mentions.ts (find + id) · check.ts (recompute)
src/pdf/       pdf.js extraction and line grouping
src/llm/       prompt + JSON schema + validation · remote.ts (Amplify client)
amplify/       backend: link-claims function, Function URL, quota table
evals/         generated decks, scorer, results
```

## Limits

- Text PDFs only. Scanned decks need OCR first.
- Charts are read only as far as their labels are text.
- Recount checks that numbers agree with each other, not that they are true.
- A bare `$` is read as US dollars, so a Hong Kong deck that mixes `$` and
  `HK$` will be flagged as mixing currencies.

## License

MIT
