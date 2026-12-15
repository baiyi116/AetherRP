import type { RegexRule } from '../types/models.js';

export function parseSillyTavernRegex(raw: any): Array<Omit<RegexRule, 'id' | 'createdAt' | 'scope' | 'targetId'>> {
  const list = Array.isArray(raw) ? raw : [raw];
  return list
    .filter((r) => r && typeof r.findRegex === 'string')
    .map((r) => ({
      name: String(r.scriptName || r.name || '未命名正则'),
      findRegex: String(r.findRegex),
      replaceString: String(r.replaceString ?? ''),
      enabled: r.disabled !== true,
      placement: Array.isArray(r.placement) ? r.placement.map(Number) : [2],
      markdownOnly: Boolean(r.markdownOnly ?? true),
      promptOnly: Boolean(r.promptOnly ?? false),
    }));
}

function compileRegex(patternStr: string): RegExp | null {
  try {
    if (patternStr.startsWith('/') && patternStr.lastIndexOf('/') > 0) {
      const lastSlash = patternStr.lastIndexOf('/');
      const body = patternStr.slice(1, lastSlash);
      const flags = patternStr.slice(lastSlash + 1);
      return new RegExp(body, flags);
    }
    return new RegExp(patternStr, 'g');
  } catch {
    return null;
  }
}

export function applyRegexRules(
  text: string,
  rules: RegexRule[],
  opts: { mode: 'display' | 'prompt'; placement: number }
): string {
  let result = text;
  for (const rule of rules) {
    if (!rule.enabled) continue;
    if (!rule.placement.includes(opts.placement)) continue;
    if (opts.mode === 'display' && rule.promptOnly) continue;
    if (opts.mode === 'prompt' && rule.markdownOnly) continue;

    const re = compileRegex(rule.findRegex);
    if (!re) continue;
    try {
      result = result.replace(re, rule.replaceString);
    } catch {
      // Ignore malformed replacement at runtime
    }
  }
  return result;
}
