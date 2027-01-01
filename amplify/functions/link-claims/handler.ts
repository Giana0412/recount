// Receives only the numbers found in the browser (id, page, number, its line),
// never the PDF. Returns the model's links as ids, already checked against the
// ids it was given; the browser does every calculation itself.
//
// Served from a Lambda Function URL (up to 120 s) rather than AppSync (30 s cap).
import Anthropic from '@anthropic-ai/sdk';
import { AnthropicBedrock } from '@anthropic-ai/bedrock-sdk';
import { jsonSchemaOutputFormat } from '@anthropic-ai/sdk/helpers/json-schema';
import { DynamoDBClient, UpdateItemCommand, ConditionalCheckFailedException } from '@aws-sdk/client-dynamodb';
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';
import { buildPrompt, CLAIM_SCHEMA, LIMITS, validateClaims } from '../../../src/llm/prompt';
import type { FoundMention } from '../../../src/engine/mentions';

/** Requests allowed per UTC day, in total and per caller IP. */
export const QUOTA = { daily: 100, perIp: 15 } as const;

function client(): { api: Anthropic | AnthropicBedrock; model: string } {
  if (process.env.PROVIDER === 'anthropic') {
    return { api: new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY }), model: process.env.ANTHROPIC_MODEL! };
  }
  return { api: new AnthropicBedrock({ awsRegion: process.env.AWS_REGION }), model: process.env.BEDROCK_MODEL! };
}

/** One line of plain text: no newlines or separators a caller could use to smuggle instructions. */
const flat = (s: string, max: number) => s.replace(/[\u0000-\u001f\u007f|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function cleanMentions(input: unknown): FoundMention[] {
  if (!Array.isArray(input)) throw new Error('mentions must be an array');
  if (input.length > LIMITS.maxMentions) throw new Error(`too many numbers (max ${LIMITS.maxMentions})`);
  return input.map((m, i) => {
    if (typeof m?.id !== 'string' || !/^p\d{1,4}-n\d{1,4}$/.test(m.id) || typeof m?.raw !== 'string' || typeof m?.page !== 'number') {
      throw new Error(`bad mention at ${i}`);
    }
    return { id: m.id, page: m.page, raw: flat(m.raw, 40), context: flat(String(m.context ?? ''), LIMITS.maxContextChars) };
  });
}

const ddb = new DynamoDBClient({});

/** Atomically count this request against the day's limits. False when over. */
async function takeQuota(ip: string): Promise<boolean> {
  const table = process.env.QUOTA_TABLE;
  if (!table) return true; // local runs
  const day = new Date().toISOString().slice(0, 10);
  const ttl = Math.floor(Date.now() / 1000) + 2 * 86400;
  for (const [k, max] of [[`all#${day}`, QUOTA.daily], [`ip#${ip}#${day}`, QUOTA.perIp]] as const) {
    try {
      await ddb.send(new UpdateItemCommand({
        TableName: table,
        Key: { k: { S: k } },
        UpdateExpression: 'ADD n :one SET #t = :ttl',
        ConditionExpression: 'attribute_not_exists(n) OR n < :max',
        ExpressionAttributeNames: { '#t': 'ttl' },
        ExpressionAttributeValues: { ':one': { N: '1' }, ':max': { N: String(max) }, ':ttl': { N: String(ttl) } },
      }));
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  }
  return true;
}

const reply = (status: number, body: unknown): APIGatewayProxyResultV2 => ({
  statusCode: status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  if (event.requestContext?.http?.method !== 'POST') return reply(405, { error: 'POST only' });
  if ((event.body?.length ?? 0) > 200_000) return reply(413, { error: 'request too large' });
  let mentions: FoundMention[];
  try {
    const body = JSON.parse(event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body ?? '');
    mentions = cleanMentions(body?.mentions);
  } catch (e) {
    return reply(400, { error: (e as Error).message });
  }
  if (mentions.length === 0) return reply(200, { claims: [] });
  if (!(await takeQuota(event.requestContext.http.sourceIp ?? 'unknown'))) {
    return reply(429, { error: 'Daily limit reached. Try again tomorrow, or run it locally with your own key.' });
  }

  try {
    const { api, model } = client();
    const response = await api.messages.parse({
      model,
      max_tokens: 8000,
      output_config: { effort: 'medium', format: jsonSchemaOutputFormat(CLAIM_SCHEMA) },
      messages: [{ role: 'user', content: buildPrompt(mentions) }],
    });
    if (response.stop_reason !== 'end_turn' || !response.parsed_output) {
      // refusal, max_tokens or schema_enforcement_failed: report it, link nothing
      return reply(200, { claims: [], error: `model stopped: ${response.stop_reason}` });
    }
    // Only well-formed links to known ids leave this function, with short notes.
    const claims = validateClaims(response.parsed_output, mentions)
      .map(({ kind, result, operands, note }) => ({ kind, result, operands, note: flat(note ?? '', 160) }));
    return reply(200, { claims, usage: { input: response.usage.input_tokens, output: response.usage.output_tokens } });
  } catch (e) {
    console.error(e);
    return reply(502, { error: 'The model call failed. Please try again.' });
  }
};
