import { v4 as uuidv4 } from 'uuid';
import type { Lorebook, LorebookEntry, ModelEndpoint, Phase2Config } from '../types/models.js';
import { completeAssistantTask } from './llmClient.js';
import { getEffectivePrompt } from './promptRegistry.js';

export interface TriggeredLorebookItem {
  lorebookId: string;
  lorebookName: string;
  entry: LorebookEntry;
  reason: 'constant' | 'keyword' | 'semantic' | 'ai_added';
  matchedKey?: string;
  score?: number;
}

export interface LorebookEvaluationResult {
  triggered: TriggeredLorebookItem[];
  droppedByCurator: Array<{ lorebookName: string; uid: string; title: string }>;
  curatorNote?: string;
}

/**
 * Parse SillyTavern World Info / Lorebook JSON (supports both { entries: { "0": {...} } } and { entries: [...] }).
 */
export function parseSillyTavernLorebook(raw: Record<string, any>, fallbackName: string): {
  name: string;
  description: string;
  entries: LorebookEntry[];
} {
  const rawEntries = raw.entries
    ? Array.isArray(raw.entries)
      ? raw.entries
      : Object.values(raw.entries)
    : [];

  const entries: LorebookEntry[] = rawEntries.map((e: any, idx: number) => {
    const keys = Array.isArray(e.key)
      ? e.key.map(String).filter(Boolean)
      : Array.isArray(e.keys)
      ? e.keys.map(String).filter(Boolean)
      : [];
    const secondaryKeys = Array.isArray(e.keysecondary)
      ? e.keysecondary.map(String).filter(Boolean)
      : Array.isArray(e.secondary_keys)
      ? e.secondary_keys.map(String).filter(Boolean)
      : [];

    let position: LorebookEntry['position'] = 'after_char';
    if (e.position === 0 || e.position === 'before_char') position = 'before_char';
    else if (e.position === 4 || e.position === 'at_depth') position = 'at_depth';

    const roleMap: Record<number, 'system' | 'user' | 'assistant'> = {
      0: 'system',
      1: 'user',
      2: 'assistant',
    };

    return {
      uid: String(e.uid ?? e.id ?? uuidv4()),
      title: String(e.comment || e.name || keys.slice(0, 3).join(', ') || `条目 ${idx + 1}`),
      keys,
      secondaryKeys,
      content: String(e.content || ''),
      enabled: e.disable !== true && e.enabled !== false,
      constant: Boolean(e.constant),
      selective: Boolean(e.selective),
      order: Number(e.order ?? e.insertion_order ?? 100),
      position,
      depth: Number(e.depth ?? 4),
      role: roleMap[Number(e.role ?? 0)] || 'system',
      probability: Number(e.probability ?? 100),
      excludeRecursion: Boolean(e.excludeRecursion),
      summary: typeof e.summary === 'string' ? e.summary : undefined,
    };
  });

  return {
    name: String(raw.name || fallbackName),
    description: String(raw.description || ''),
    entries,
  };
}

function matchKeyword(text: string, key: string): boolean {
  const trimmed = key.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && trimmed.lastIndexOf('/') > 0) {
    const lastSlash = trimmed.lastIndexOf('/');
    const pattern = trimmed.slice(1, lastSlash);
    const flags = trimmed.slice(lastSlash + 1) || 'i';
    try {
      return new RegExp(pattern, flags).test(text);
    } catch {
      return text.toLowerCase().includes(trimmed.toLowerCase());
    }
  }
  return text.toLowerCase().includes(trimmed.toLowerCase());
}

/**
 * Bilingual (CJK bigram + Latin word) tokenizer for local fast semantic similarity (Layer 3).
 */
function tokenizeForSemantic(text: string): string[] {
  const lower = text.toLowerCase();
  const tokens: string[] = [];

  // English / alphanumeric words (>=2 chars)
  const words = lower.match(/[a-z0-9_]{2,}/g);
  if (words) tokens.push(...words);

  // CJK unigrams (for rare/distinctive chars) + bigrams (strong semantic signal in Chinese)
  const cjkChunks = lower.match(/[\u4e00-\u9fff]+/g);
  if (cjkChunks) {
    for (const chunk of cjkChunks) {
      if (chunk.length === 1) {
        tokens.push(chunk);
      } else {
        for (let i = 0; i < chunk.length - 1; i++) {
          tokens.push(chunk.slice(i, i + 2));
        }
      }
    }
  }
  return tokens;
}

function buildTfVector(tokens: string[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const t of tokens) {
    map.set(t, (map.get(t) || 0) + 1);
  }
  return map;
}

function computeSemanticCandidates(
  lorebooks: Lorebook[],
  seenKeys: Set<string>,
  queryText: string,
  threshold: number,
  topK: number
): TriggeredLorebookItem[] {
  const queryTokens = tokenizeForSemantic(queryText);
  if (queryTokens.length === 0) return [];

  // Gather candidate documents
  const candidates: Array<{ lb: Lorebook; entry: LorebookEntry; vec: Map<string, number> }> = [];
  const df = new Map<string, number>();

  for (const lb of lorebooks) {
    for (const entry of lb.entries) {
      const uniqueKey = `${lb.id}:${entry.uid}`;
      if (seenKeys.has(uniqueKey) || !entry.enabled || entry.constant || !entry.content.trim()) continue;
      // Weight title + keys + summary higher than raw body
      const docText = `${entry.title} ${entry.title} ${entry.keys.join(' ')} ${entry.summary || ''} ${entry.content.slice(0, 600)}`;
      const vec = buildTfVector(tokenizeForSemantic(docText));
      if (vec.size === 0) continue;
      candidates.push({ lb, entry, vec });
      for (const term of vec.keys()) {
        df.set(term, (df.get(term) || 0) + 1);
      }
    }
  }

  if (candidates.length === 0) return [];
  const totalDocs = candidates.length + 1;
  const queryVec = buildTfVector(queryTokens);

  // Compute IDF-weighted cosine similarity
  const idf = (term: string) => Math.log(1 + totalDocs / (1 + (df.get(term) || 0)));

  let queryNormSq = 0;
  const weightedQuery = new Map<string, number>();
  for (const [term, tf] of queryVec) {
    const w = (1 + Math.log(tf)) * idf(term);
    weightedQuery.set(term, w);
    queryNormSq += w * w;
  }
  const queryNorm = Math.sqrt(queryNormSq);
  if (queryNorm === 0) return [];

  const scored: Array<{ lb: Lorebook; entry: LorebookEntry; score: number }> = [];
  for (const cand of candidates) {
    let dot = 0;
    let docNormSq = 0;
    for (const [term, tf] of cand.vec) {
      const w = (1 + Math.log(tf)) * idf(term);
      docNormSq += w * w;
      const qw = weightedQuery.get(term);
      if (qw) dot += w * qw;
    }
    const docNorm = Math.sqrt(docNormSq);
    if (docNorm === 0) continue;
    const score = dot / (queryNorm * docNorm);
    if (score >= threshold) {
      scored.push({ lb: cand.lb, entry: cand.entry, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, topK).map((s) => ({
    lorebookId: s.lb.id,
    lorebookName: s.lb.name,
    entry: s.entry,
    reason: 'semantic',
    score: Number(s.score.toFixed(3)),
  }));
}

function extractJsonObject(raw: string): Record<string, any> | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(raw.slice(start, end + 1));
  } catch {
    return null;
  }
}

/**
 * Auto-generate concise 1-sentence catalog summaries for a Lorebook using the assistant LLM.
 */
export async function generateLorebookCatalog(
  lorebook: Lorebook,
  endpoint: ModelEndpoint,
  onlyMissing = true
): Promise<{ updatedEntries: LorebookEntry[]; generatedCount: number }> {
  const targets = lorebook.entries.filter((e) => e.content.trim() && (!onlyMissing || !e.summary?.trim()));
  if (targets.length === 0) {
    return { updatedEntries: lorebook.entries, generatedCount: 0 };
  }

  const summaryMap = new Map<string, string>();
  const batchSize = 20;

  for (let i = 0; i < targets.length; i += batchSize) {
    const batch = targets.slice(i, i + batchSize);
    const inputList = batch.map((e) => ({
      uid: e.uid,
      title: e.title,
      keys: e.keys.slice(0, 6),
      snippet: e.content.slice(0, 320),
    }));

    const raw = await completeAssistantTask({
      endpoint,
      systemPrompt: getEffectivePrompt('lorebook_catalog'),
      userPrompt: JSON.stringify(inputList),
      temperature: 0.2,
      maxTokens: 4096,
    });

    const parsed = extractJsonObject(raw);
    const summaries = parsed?.summaries && typeof parsed.summaries === 'object' ? parsed.summaries : parsed;
    if (summaries) {
      for (const e of batch) {
        if (typeof summaries[e.uid] === 'string' && summaries[e.uid].trim()) {
          summaryMap.set(e.uid, summaries[e.uid].trim().slice(0, 60));
        }
      }
    }
  }

  const updatedEntries = lorebook.entries.map((e) =>
    summaryMap.has(e.uid) ? { ...e, summary: summaryMap.get(e.uid) } : e
  );
  return { updatedEntries, generatedCount: summaryMap.size };
}

/**
 * 4-Layer Hybrid Lorebook Trigger Engine:
 * - Layer 1: Constant entries
 * - Layer 2: Keyword / Regex / 1-level recursion
 * - Layer 3: Local Semantic similarity recall (broader than exact keywords)
 * - Layer 4: LLM Curator (reviews L1-L3 results against auto-catalog, prunes false positives & adds missed entries)
 */
export async function evaluateLorebooks4Layer(params: {
  lorebooks: Lorebook[];
  recentMessagesText: string;
  phase2Config: Phase2Config;
  curatorEndpoint?: ModelEndpoint | null;
  skipAiCurator?: boolean;
}): Promise<LorebookEvaluationResult> {
  const { lorebooks, recentMessagesText, phase2Config, curatorEndpoint, skipAiCurator } = params;
  const triggered: TriggeredLorebookItem[] = [];
  const seen = new Set<string>();

  const tryMatchEntry = (
    lb: Lorebook,
    entry: LorebookEntry,
    scanText: string,
    isRecursion: boolean
  ): boolean => {
    const uniqueKey = `${lb.id}:${entry.uid}`;
    if (seen.has(uniqueKey) || !entry.enabled || !entry.content.trim()) return false;
    if (isRecursion && entry.excludeRecursion) return false;

    // Layer 1: Constant
    if (entry.constant) {
      seen.add(uniqueKey);
      triggered.push({ lorebookId: lb.id, lorebookName: lb.name, entry, reason: 'constant' });
      return true;
    }

    // Layer 2: Keyword / Regex
    if (entry.keys.length === 0) return false;
    const matchedPrimary = entry.keys.find((k) => matchKeyword(scanText, k));
    if (!matchedPrimary) return false;

    if (entry.selective && entry.secondaryKeys.length > 0) {
      const matchedSecondary = entry.secondaryKeys.some((k) => matchKeyword(scanText, k));
      if (!matchedSecondary) return false;
    }

    if (entry.probability < 100 && Math.random() * 100 > entry.probability) {
      return false;
    }

    seen.add(uniqueKey);
    triggered.push({
      lorebookId: lb.id,
      lorebookName: lb.name,
      entry,
      reason: 'keyword',
      matchedKey: matchedPrimary,
    });
    return true;
  };

  // Pass 1: Layer 1 (Constant) + Layer 2 (Keyword)
  for (const lb of lorebooks) {
    for (const entry of lb.entries) {
      tryMatchEntry(lb, entry, recentMessagesText, false);
    }
  }

  // Pass 2: 1-level keyword recursion
  const recursiveText = triggered.map((t) => t.entry.content).join('\n');
  if (recursiveText) {
    for (const lb of lorebooks) {
      for (const entry of lb.entries) {
        tryMatchEntry(lb, entry, recursiveText, true);
      }
    }
  }

  // Layer 3: Semantic Broad Recall
  if (phase2Config.lorebook.enableSemanticLayer && recentMessagesText.trim()) {
    const semanticHits = computeSemanticCandidates(
      lorebooks,
      seen,
      recentMessagesText,
      phase2Config.lorebook.semanticThreshold,
      phase2Config.lorebook.semanticTopK
    );
    for (const hit of semanticHits) {
      const uniqueKey = `${hit.lorebookId}:${hit.entry.uid}`;
      seen.add(uniqueKey);
      triggered.push(hit);
    }
  }

  const droppedByCurator: Array<{ lorebookName: string; uid: string; title: string }> = [];
  let curatorNote: string | undefined;

  // Layer 4: LLM Curator (reviews L1-L3 + full catalog -> prune false positives + add missed)
  const shouldRunCurator =
    !skipAiCurator &&
    phase2Config.lorebook.enableAiCurator &&
    curatorEndpoint &&
    curatorEndpoint.apiKey?.trim() &&
    lorebooks.some((lb) => lb.entries.some((e) => e.enabled && !e.constant));

  if (shouldRunCurator) {
    try {
      const entryLookup = new Map<string, { lb: Lorebook; entry: LorebookEntry }>();
      const catalogList: Array<{ id: string; title: string; summary: string }> = [];

      for (const lb of lorebooks) {
        for (const entry of lb.entries) {
          if (!entry.enabled || entry.constant || !entry.content.trim()) continue;
          const compositeId = `${lb.id}:${entry.uid}`;
          entryLookup.set(compositeId, { lb, entry });
          if (!seen.has(compositeId)) {
            catalogList.push({
              id: compositeId,
              title: `${lb.name}/${entry.title}`,
              summary: entry.summary || entry.content.slice(0, 60).replace(/\s+/g, ' '),
            });
          }
        }
      }

      const preTriggeredList = triggered
        .filter((t) => t.reason !== 'constant')
        .map((t) => ({
          id: `${t.lorebookId}:${t.entry.uid}`,
          title: `${t.lorebookName}/${t.entry.title}`,
          reason: t.reason,
          summary: t.entry.summary || t.entry.content.slice(0, 70).replace(/\s+/g, ' '),
        }));

      const curatorPrompt = JSON.stringify({
        recentDialogue: recentMessagesText.slice(-1500),
        alreadyTriggeredByLayers1To3: preTriggeredList,
        untriggeredCatalog: catalogList.slice(0, 80),
      });

      const raw = await completeAssistantTask({
        endpoint: curatorEndpoint,
        systemPrompt: getEffectivePrompt('lorebook_curator'),
        userPrompt: curatorPrompt,
        temperature: 0.15,
        maxTokens: 2048,
        retries: phase2Config.lorebook.autoRetryCount,
      });

      const parsed = extractJsonObject(raw);
      if (parsed) {
        const dropSet = new Set<string>(Array.isArray(parsed.dropIds) ? parsed.dropIds.map(String) : []);
        const addIds: string[] = Array.isArray(parsed.addIds) ? parsed.addIds.map(String) : [];
        if (typeof parsed.note === 'string') curatorNote = parsed.note;

        // Prune false positives (never drop constant entries)
        for (let i = triggered.length - 1; i >= 0; i--) {
          const item = triggered[i];
          const compositeId = `${item.lorebookId}:${item.entry.uid}`;
          if (item.reason !== 'constant' && dropSet.has(compositeId)) {
            droppedByCurator.push({
              lorebookName: item.lorebookName,
              uid: item.entry.uid,
              title: item.entry.title,
            });
            triggered.splice(i, 1);
            seen.delete(compositeId);
          }
        }

        // Add missed entries
        for (const compositeId of addIds.slice(0, 3)) {
          if (seen.has(compositeId)) continue;
          const found = entryLookup.get(compositeId);
          if (found) {
            seen.add(compositeId);
            triggered.push({
              lorebookId: found.lb.id,
              lorebookName: found.lb.name,
              entry: found.entry,
              reason: 'ai_added',
            });
          }
        }
      }
    } catch (err: any) {
      curatorNote = `AI 审校层本次降级跳过（已保留前 3 层结果）：${err?.message || '调用失败'}`;
    }
  }

  triggered.sort((a, b) => a.entry.order - b.entry.order);
  return { triggered, droppedByCurator, curatorNote };
}
