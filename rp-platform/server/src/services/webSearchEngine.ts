import { getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { completeAssistantTask, resolveEndpoint } from './llmClient.js';
import { getEffectivePrompt } from './promptRegistry.js';

export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Live Web Search ("狐搜"):
 * - Supports Tavily API (if API key configured)
 * - Falls back to zero-config DuckDuckGo HTML + Chinese Wikipedia API so it works out-of-the-box!
 */
export async function performWebSearch(query: string, maxResults = 5): Promise<WebSearchResultItem[]> {
  const q = query.trim();
  if (!q) return [];
  const cfg = getPhase2Config().webSearch;

  if (cfg?.provider === 'tavily' && cfg.tavilyApiKey?.trim()) {
    try {
      const res = await fetch('https://api.tavily.com/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          api_key: cfg.tavilyApiKey.trim(),
          query: q,
          max_results: maxResults,
          search_depth: 'basic',
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { results?: Array<{ title: string; url: string; content: string }> };
        if (Array.isArray(data.results) && data.results.length > 0) {
          return data.results.slice(0, maxResults).map((r) => ({
            title: r.title || '',
            url: r.url || '',
            snippet: (r.content || '').slice(0, 320),
          }));
        }
      }
    } catch {
      // fall through to free search
    }
  }

  // Free DuckDuckGo Lite HTML search
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
    });
    if (res.ok) {
      const html = await res.text();
      const results: WebSearchResultItem[] = [];
      const itemRe = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
      let m: RegExpExecArray | null;
      while ((m = itemRe.exec(html)) !== null && results.length < maxResults) {
        const cleanTitle = m[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const cleanSnippet = m[3].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        if (cleanTitle) {
          results.push({ title: cleanTitle, url: m[1], snippet: cleanSnippet });
        }
      }
      if (results.length > 0) return results;
    }
  } catch {
    // fallback to Wikipedia API
  }

  // Fallback: Chinese Wikipedia opensearch + extracts
  try {
    const wikiUrl = `https://zh.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      q
    )}&utf8=&format=json&srlimit=${maxResults}`;
    const res = await fetch(wikiUrl, { headers: { 'User-Agent': 'AetherRP/1.0' } });
    if (res.ok) {
      const data = (await res.json()) as any;
      const items = data?.query?.search || [];
      return items.map((it: any) => ({
        title: String(it.title || ''),
        url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(String(it.title || ''))}`,
        snippet: String(it.snippet || '').replace(/<[^>]+>/g, ''),
      }));
    }
  } catch {
    // ignore
  }

  return [];
}

/**
 * Optional Auto-Search before reply: asks assistant LLM whether external real-world facts are needed,
 * executes search if needed, and returns a concise objective reference card.
 */
export async function maybeAutoSearchForTurn(recentDialogue: string): Promise<{ query: string; summary: string } | null> {
  const cfg = getPhase2Config();
  if (!cfg.webSearch?.enabled || !cfg.webSearch.autoSearchBeforeReply) return null;

  try {
    const endpoint = resolveEndpoint(getModelRouterConfig(), 'assistant');
    const raw = await completeAssistantTask({
      endpoint,
      systemPrompt: getEffectivePrompt('web_search_decide'),
      userPrompt: recentDialogue.slice(-1000),
      temperature: 0.1,
      maxTokens: 300,
    });
    const m = raw.match(/\{[\s\S]*\}/);
    if (!m) return null;
    const parsed = JSON.parse(m[0]);
    if (!parsed.needSearch || !parsed.query?.trim()) return null;

    const hits = await performWebSearch(String(parsed.query), 4);
    if (hits.length === 0) return null;
    const summary = hits.map((h, i) => `${i + 1}. ${h.title}：${h.snippet}`).join('\n');
    return { query: String(parsed.query), summary };
  } catch {
    return null;
  }
}
