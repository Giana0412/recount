// The Lambda end to end, with the model replaced by a stub.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { APIGatewayProxyEventV2 } from 'aws-lambda';

const parse = vi.fn();
vi.mock('@anthropic-ai/bedrock-sdk', () => ({ AnthropicBedrock: class { messages = { parse }; } }));

const { handler } = await import('./handler');

const event = (body: unknown, method = 'POST') => ({
  body: JSON.stringify(body), isBase64Encoded: false,
  requestContext: { http: { method, sourceIp: '1.2.3.4' } },
}) as unknown as APIGatewayProxyEventV2;

const mentions = [
  { id: 'p1-n1', page: 1, raw: 'HKD 48.0M', context: 'Revenue HKD 48.0M' },
  { id: 'p3-n1', page: 3, raw: 'HKD 480M', context: 'Outlook HKD 480M' },
];

type Res = { statusCode: number; body: string };

describe('link-claims handler', () => {
  beforeEach(() => { parse.mockReset(); process.env.BEDROCK_MODEL = 'global.anthropic.claude-opus-5-6'; });

  it('rejects non-POST and bad input without calling the model', async () => {
    expect(((await handler(event({}, 'GET'))) as Res).statusCode).toBe(405);
    expect(((await handler(event({ mentions: 'x' }))) as Res).statusCode).toBe(400);
    expect(parse).not.toHaveBeenCalled();
  });

  it('returns only links to ids it was given, with short notes', async () => {
    parse.mockResolvedValue({
      stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 5 },
      parsed_output: { claims: [
        { kind: 'same', result: 'p1-n1', operands: ['p3-n1'], note: 'revenue\n'.repeat(50) },
        { kind: 'sum', result: 'p9-n9', operands: ['p1-n1'], note: 'invented id' },
      ] },
    });
    const res = (await handler(event({ mentions }))) as Res;
    const body = JSON.parse(res.body);
    expect(res.statusCode).toBe(200);
    expect(body.claims).toHaveLength(1);
    expect(body.claims[0].note.length).toBeLessThanOrEqual(160);
    expect(body.claims[0].note).not.toMatch(/\n/);
    expect(parse.mock.calls[0][0].model).toBe('global.anthropic.claude-opus-5-6');
  });

  it('reports a stopped model and a failed call instead of throwing', async () => {
    parse.mockResolvedValueOnce({ stop_reason: 'refusal', parsed_output: null, usage: {} });
    expect(JSON.parse(((await handler(event({ mentions }))) as Res).body).error).toMatch(/refusal/);
    parse.mockRejectedValueOnce(new Error('schema_enforcement_failed'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(((await handler(event({ mentions }))) as Res).statusCode).toBe(502);
  });
});
