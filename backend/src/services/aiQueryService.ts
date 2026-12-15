import Anthropic from '@anthropic-ai/sdk';
import { env } from '../config/env.js';

/** What Claude understood the user is looking for. */
export interface InterpretedQuery {
  /** Best search string for a map geocoder, e.g. 「臺北市兒童美術館」. */
  searchText: string;
  /** Other official or common names worth trying. */
  alternatives: string[];
  /** City/county in Traditional Chinese, e.g. 「臺北市」; empty if unknown. */
  city: string;
}

const SYSTEM_PROMPT = `You turn what a driver typed into a parking-map search box in Taiwan into precise geocoder queries.
The driver wants to park near the place they describe. Most searches are in Taipei or New Taipei unless they say otherwise.
Use the place's official or most common full name in Traditional Chinese, including the city when it helps a geocoder (for example 兒童美術館 → 臺北市兒童美術館).
Strip filler words such as 附近, 停車, 我要去, 那個. Keep a street address as an address, normalized (e.g. 忠孝東路四段100號).
Give up to 3 alternatives (other official names, English name, or the street address if you are confident). Never invent an address you are unsure of.
If the text is already a precise name or address, return it unchanged.`;

const SCHEMA = {
  type: 'object',
  properties: {
    searchText: { type: 'string' },
    alternatives: { type: 'array', items: { type: 'string' } },
    city: { type: 'string' },
  },
  required: ['searchText', 'alternatives', 'city'],
  additionalProperties: false,
} as const;

let client: Anthropic | null = null;
function getClient(): Anthropic {
  client ??= new Anthropic({ apiKey: env.anthropicApiKey, timeout: 8000, maxRetries: 1 });
  return client;
}

export function isAiSearchEnabled(): boolean {
  return Boolean(env.anthropicApiKey);
}

const cache = new Map<string, InterpretedQuery>();

/** Ask Claude to rewrite a free-form query. Returns null when AI is off or the call fails. */
export async function interpretQuery(query: string): Promise<InterpretedQuery | null> {
  const q = query.trim();
  if (!q || !isAiSearchEnabled()) return null;
  const cached = cache.get(q);
  if (cached) return cached;

  try {
    const response = await getClient().beta.messages.create({
      model: env.aiSearchModel,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM_PROMPT,
      messages: [{ role: 'user', content: q }],
    });
    if (response.stop_reason !== 'end_turn') return null;
    const text = response.content.find((b) => b.type === 'text');
    if (!text || text.type !== 'text') return null;
    const parsed = JSON.parse(text.text) as InterpretedQuery;
    if (!parsed.searchText?.trim()) return null;
    const result: InterpretedQuery = {
      searchText: parsed.searchText.trim(),
      alternatives: (parsed.alternatives ?? []).map((s) => s.trim()).filter(Boolean).slice(0, 3),
      city: parsed.city?.trim() ?? '',
    };
    if (cache.size > 500) cache.clear();
    cache.set(q, result);
    return result;
  } catch (err) {
    console.warn('[ai-search] Claude query rewrite failed:', err instanceof Error ? err.message : err);
    return null;
  }
}
