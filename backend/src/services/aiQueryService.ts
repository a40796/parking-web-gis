import { env } from '../config/env.js';

/** What the LLM understood the user is looking for. */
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

export function isAiSearchEnabled(): boolean {
  return Boolean(env.llmBaseUrl && env.llmModel);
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

/**
 * Ask the self-hosted LLM (any OpenAI-compatible /v1/chat/completions server:
 * Ollama, llama.cpp, vLLM, LM Studio) to rewrite a free-form query.
 * Returns null when AI is off or the call fails, so search falls back to the raw text.
 */
export async function interpretQuery(query: string): Promise<InterpretedQuery | null> {
  const q = query.trim();
  if (!q || !isAiSearchEnabled()) return null;
  const cached = cache.get(q);
  if (cached) return cached;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), env.llmTimeoutMs);
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.llmApiKey) headers.Authorization = `Bearer ${env.llmApiKey}`;
    const res = await fetch(`${env.llmBaseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers,
      body: JSON.stringify({
        model: env.llmModel,
        temperature: 0,
        max_tokens: 300,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: q },
        ],
      }),
    });
    if (!res.ok) {
      console.warn('[ai-search] LLM HTTP', res.status, (await res.text()).slice(0, 200));
      return null;
    }
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const result = parseInterpretation(data.choices?.[0]?.message?.content ?? '');
    if (!result) return null;
    if (cache.size > 500) cache.clear();
    cache.set(q, result);
    return result;
  } catch (err) {
    console.warn('[ai-search] LLM query rewrite failed:', err instanceof Error ? err.message : err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
