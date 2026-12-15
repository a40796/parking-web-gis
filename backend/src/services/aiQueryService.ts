import { env } from '../config/env.js';

/** What Gemma understood the user is looking for. */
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
If the text is already a precise name or address, return it unchanged.
Reply with only a JSON object: {"searchText": string, "alternatives": string[], "city": string}`;

const SCHEMA = {
  type: 'object',
  properties: {
    searchText: { type: 'string' },
    alternatives: { type: 'array', items: { type: 'string' } },
    city: { type: 'string' },
  },
  required: ['searchText', 'alternatives', 'city'],
};

export function isAiSearchEnabled(): boolean {
  return Boolean(env.gemmaApiUrl && env.gemmaUsername && env.gemmaPassword);
}

/** Pull the first JSON object out of a model reply (handles ```json fences and stray text). */
export function parseInterpretation(text: string): InterpretedQuery | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(text.slice(start, end + 1)) as Partial<InterpretedQuery>;
    const searchText = typeof raw.searchText === 'string' ? raw.searchText.trim() : '';
    if (!searchText) return null;
    return {
      searchText,
      alternatives: Array.isArray(raw.alternatives)
        ? raw.alternatives.filter((s): s is string => typeof s === 'string').map((s) => s.trim()).filter(Boolean).slice(0, 3)
        : [],
      city: typeof raw.city === 'string' ? raw.city.trim() : '',
    };
  } catch {
    return null;
  }
}

const cache = new Map<string, InterpretedQuery>();

// JWT from the kotonoha Gemma API (POST /api/login), reused until shortly before it expires.
let token: { value: string; expiresAt: number } | null = null;

function baseUrl(): string {
  return env.gemmaApiUrl.replace(/\/+$/, '');
}

async function login(signal: AbortSignal): Promise<string | null> {
  const res = await fetch(`${baseUrl()}/api/login`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: env.gemmaUsername, password: env.gemmaPassword }),
  });
  if (!res.ok) {
    console.warn('[ai-search] Gemma login HTTP', res.status);
    return null;
  }
  const data = (await res.json()) as { token?: string; expires_at?: string | number };
  if (!data.token) return null;
  const exp =
    typeof data.expires_at === 'number'
      ? data.expires_at * (data.expires_at < 1e12 ? 1000 : 1)
      : Date.parse(data.expires_at ?? '') || Date.now() + 50 * 60_000;
  token = { value: data.token, expiresAt: exp - 60_000 };
  return token.value;
}

async function getToken(signal: AbortSignal): Promise<string | null> {
  if (token && token.expiresAt > Date.now()) return token.value;
  return login(signal);
}

async function chat(q: string, bearer: string, signal: AbortSignal): Promise<Response> {
  return fetch(`${baseUrl()}/api/chat`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
    body: JSON.stringify({
      ...(env.gemmaModel ? { model: env.gemmaModel } : {}),
      stream: false,
      web_search: false,
      think: false,
      format: SCHEMA,
      options: { temperature: 0, num_predict: 300 },
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: q },
      ],
    }),
  });
}

/**
 * Ask Albert's self-hosted Gemma (kotonoha API at ai.kansoapp.org) to rewrite a free-form query.
 * Returns null when AI is off or the call fails, so search falls back to the raw text.
 */
export async function interpretQuery(query: string): Promise<InterpretedQuery | null> {
  const q = query.trim();
  if (!q || !isAiSearchEnabled()) return null;
  const cached = cache.get(q);
  if (cached) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.gemmaTimeoutMs);
  try {
    let bearer = await getToken(controller.signal);
    if (!bearer) return null;
    let res = await chat(q, bearer, controller.signal);
    if (res.status === 401) {
      token = null;
      bearer = await login(controller.signal);
      if (!bearer) return null;
      res = await chat(q, bearer, controller.signal);
    }
    if (!res.ok) {
      console.warn('[ai-search] Gemma chat HTTP', res.status, (await res.text()).slice(0, 200));
      return null;
    }
    const data = (await res.json()) as { reply?: string };
    const result = parseInterpretation(data.reply ?? '');
    if (!result) return null;
    if (cache.size > 500) cache.clear();
    cache.set(q, result);
    return result;
  } catch (err) {
    console.warn('[ai-search] Gemma query rewrite failed:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
