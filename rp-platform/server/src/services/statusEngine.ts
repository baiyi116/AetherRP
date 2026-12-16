import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { completeAssistantTask, resolveEndpoint } from './llmClient.js';
import { getEffectivePrompt } from './promptRegistry.js';
import type { ChatMessage, RegexRule, StatusSnapshot, StatusTemplate } from '../types/models.js';

export const DEFAULT_STATUS_TAGS = [
  'status',
  'status_bar',
  'statusbar',
  'status_window',
  'status_panel',
  'body_record',
  'state',
  'stats',
  'character_status',
  'char_status',
  'scene_status',
  'info_panel',
  'game_status',
  'hud',
  'panel',
  'SFW',
  'NSFW',
  'UpdateVariable',
  'mvu',
];

const STANDARD_HTML_AND_IGNORE_TAGS = new Set([
  'div', 'span', 'p', 'br', 'hr', 'b', 'i', 'u', 'em', 'strong', 'font', 'small', 'mark', 'del', 'sub', 'sup',
  'details', 'summary', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'a', 'img', 'style', 'script', 'html', 'head', 'body', 'center',
  'content', 'fox', 'start', 'end', 'story', 'narrative', 'body_text', 'ft_clock',
  'think', 'thinking', 'thought', 'draft', 'think_director', 'think_fox~', 'analysis', 'update', 'json_patch',
]);

export function mapStatusTemplateRow(row: any): StatusTemplate {
  return {
    id: row.id,
    name: row.name,
    description: row.description || '',
    mode: row.mode === 'extract_from_chat' ? 'extract_from_chat' : 'independent_llm',
    tagPatterns: JSON.parse(row.tag_patterns || '[]'),
    linkedLorebookId: row.linked_lorebook_id || null,
    analysisPrompt: row.analysis_prompt || '',
    renderHtml: row.render_html || '',
    enabled: Boolean(row.enabled),
    scope:
      row.scope === 'character' || row.scope === 'preset' || row.scope === 'orphaned' ? row.scope : 'global',
    targetId: row.target_id || null,
    legacyInfo: row.legacy_info ? JSON.parse(row.legacy_info) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapStatusSnapshotRow(row: any): StatusSnapshot {
  return {
    id: row.id,
    chatId: row.chat_id,
    messageId: row.message_id || null,
    sortOrder: Number(row.sort_order),
    templateId: row.template_id || null,
    tabName: row.tab_name,
    rawHtml: row.raw_html || '',
    structuredData: row.structured_data ? JSON.parse(row.structured_data) : null,
    createdAt: row.created_at,
  };
}

export function getAllStatusTemplates(): StatusTemplate[] {
  return db
    .prepare('SELECT * FROM status_templates ORDER BY enabled DESC, created_at ASC')
    .all()
    .map(mapStatusTemplateRow);
}

export function getAllCustomTagNames(): string[] {
  const templates = getAllStatusTemplates().filter((t) => t.enabled);
  const phase2Cfg = getPhase2Config();
  const set = new Set<string>(DEFAULT_STATUS_TAGS);
  for (const tag of phase2Cfg.status?.customExtractTags || []) {
    const clean = String(tag).replace(/[<>\/\s]/g, '').trim();
    if (clean) set.add(clean);
  }
  for (const t of templates) {
    for (const tag of t.tagPatterns || []) {
      const clean = tag.replace(/[<>\/\s]/g, '').trim();
      if (clean) set.add(clean);
    }
  }
  return Array.from(set);
}

export interface ExtractedStatusBlock {
  tabName: string;
  tagName: string;
  rawHtml: string;
  structuredData?: Record<string, any> | null;
}

function tryParsePureJsonObject(text: string): Record<string, any> | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function friendlyTabName(tagName: string): string {
  const lower = tagName.toLowerCase();
  if (lower === 'body_record') return '身体状态追踪器';
  if (lower === 'sfw' || lower === 'nsfw') return `角色状态 (${tagName.toUpperCase()})`;
  if (lower === 'updatevariable' || lower === 'mvu') return '变量更新 (MVU)';
  return `状态栏 (${tagName})`;
}

/**
 * Automatically detect and strip status blocks from an assistant message while preserving author HTML/CSS.
 * Supports:
 * 1) Built-in + user custom status XML tags (status, SFW, NSFW, UpdateVariable, body_record, etc.)
 * 2) Auto-sniffing unknown custom XML tags whose inner body is a structured JSON status object
 * 3) <details> status cards whose <summary> indicates a status panel
 */
export function extractStatusBlocksFromText(
  text: string,
  extraTagNames?: string[]
): { cleanText: string; blocks: ExtractedStatusBlock[] } {
  if (!text) return { cleanText: '', blocks: [] };
  const tagList = Array.from(new Set([...DEFAULT_STATUS_TAGS, ...(extraTagNames || [])])).filter(Boolean);
  const blocks: ExtractedStatusBlock[] = [];
  let cleanText = text;

  // 1) Extract explicit XML-style status blocks
  if (tagList.length > 0) {
    const escaped = tagList.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    const re = new RegExp(`<(${escaped})\\b[^>]*>([\\s\\S]*?)<\\/\\1>`, 'gi');
    cleanText = cleanText.replace(re, (_full, tagName: string, inner: string) => {
      const trimmed = inner.trim();
      if (trimmed) {
        const jsonObj = tryParsePureJsonObject(trimmed);
        blocks.push({
          tabName: friendlyTabName(tagName),
          tagName,
          rawHtml: jsonObj ? '' : trimmed,
          structuredData: jsonObj,
        });
      }
      return '';
    });
  }

  // 2) Auto-sniff any unknown custom XML tag containing a pure JSON status object (e.g. <custom_hud>{...}</custom_hud>)
  cleanText = cleanText.replace(/<([a-zA-Z][a-zA-Z0-9_\-]{1,32})\b[^>]*>([\s\S]*?)<\/\1>/g, (full, tagName: string, inner: string) => {
    const lower = tagName.toLowerCase();
    if (STANDARD_HTML_AND_IGNORE_TAGS.has(lower) || lower.startsWith('think')) return full;
    const jsonObj = tryParsePureJsonObject(inner);
    if (jsonObj && Object.keys(jsonObj).length >= 2) {
      blocks.push({
        tabName: friendlyTabName(tagName),
        tagName,
        rawHtml: '',
        structuredData: jsonObj,
      });
      return '';
    }
    return full;
  });

  // 3) Extract <details> status cards whose <summary> clearly indicates a status bar
  const detailsRe = /<details\b[^>]*>[\s\S]*?<summary\b[^>]*>([\s\S]*?)<\/summary>[\s\S]*?<\/details>/gi;
  cleanText = cleanText.replace(detailsRe, (fullMatch, summaryInner: string) => {
    const plainSummary = summaryInner.replace(/<[^>]+>/g, '').trim();
    if (/状态|时间与地点|属性|好感|面板|追踪|档案|位置信息|status|hud/i.test(plainSummary)) {
      blocks.push({
        tabName: plainSummary.slice(0, 18) || '折叠状态栏',
        tagName: 'details',
        rawHtml: fullMatch.trim(),
        structuredData: null,
      });
      return '';
    }
    return fullMatch;
  });

  return {
    cleanText: cleanText.replace(/\n{3,}/g, '\n\n').trim(),
    blocks,
  };
}

/**
 * Scan a chat message for non-standard paired XML tag names so users can 1-click add them as custom extract tags.
 */
export function detectUnknownXmlTags(text: string): string[] {
  const found = new Set<string>();
  const re = /<([a-zA-Z][a-zA-Z0-9_\-]{1,32})\b[^>]*>[\s\S]*?<\/\1>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const tag = m[1];
    const lower = tag.toLowerCase();
    if (!STANDARD_HTML_AND_IGNORE_TAGS.has(lower) && !lower.startsWith('think')) {
      found.add(tag);
    }
  }
  return Array.from(found);
}

function compileRuleRegex(patternStr: string): RegExp | null {
  try {
    if (patternStr.startsWith('/') && patternStr.lastIndexOf('/') > 0) {
      const last = patternStr.lastIndexOf('/');
      return new RegExp(patternStr.slice(1, last), patternStr.slice(last + 1));
    }
    return new RegExp(patternStr, 'gi');
  } catch {
    return null;
  }
}

function unwrapCodeFenceHtml(str: string): string {
  const m = str.trim().match(/^```(?:html)?\s*([\s\S]*?)```$/i);
  return m ? m[1].trim() : str;
}

/**
 * Find a character-bound display regex whose replaceString contains rich HTML/CSS beautification
 * and matches the raw status block (e.g. <SFW>{...}</SFW> -> 22KB author HTML card!).
 */
function renderWithAuthorRegex(rawMatchedBlock: string, rules: RegexRule[]): string | null {
  for (const r of rules) {
    if (!r.enabled || r.promptOnly || !r.replaceString || r.replaceString.length < 60) continue;
    if (!/<(html|style|div|script|table|details)\b|```html/i.test(r.replaceString)) continue;
    const re = compileRuleRegex(r.findRegex);
    if (!re) continue;
    re.lastIndex = 0;
    if (re.test(rawMatchedBlock)) {
      re.lastIndex = 0;
      const replaced = rawMatchedBlock.replace(re, r.replaceString);
      if (replaced && replaced !== rawMatchedBlock) {
        return unwrapCodeFenceHtml(replaced);
      }
    }
  }
  return null;
}

/**
 * Persist extracted status blocks from a newly generated assistant message (bound to message_id).
 * If the character has embedded author beautification regexes (e.g. 状态栏 / MVU / <StatusPlaceHolderImpl/>),
 * preserves the author's original HTML/CSS/JS inside rawHtml for sandboxed iframe rendering!
 */
export function saveExtractedBlocksForMessage(
  chatId: string,
  messageId: string,
  sortOrder: number,
  text: string,
  authorRegexRules: RegexRule[] = []
): StatusSnapshot[] {
  const customTags = getAllCustomTagNames();
  const { blocks } = extractStatusBlocksFromText(text, customTags);
  const now = new Date().toISOString();
  const saved: StatusSnapshot[] = [];

  for (const blk of blocks) {
    // Reconstruct raw tag block to test against character's author beautification regexes
    const rawTagPayload =
      blk.tagName === 'details'
        ? blk.rawHtml
        : `<${blk.tagName}>${blk.structuredData ? JSON.stringify(blk.structuredData) : blk.rawHtml}</${blk.tagName}>`;

    const authorBeautifiedHtml = renderWithAuthorRegex(rawTagPayload, authorRegexRules);
    const finalHtml = authorBeautifiedHtml || blk.rawHtml;

    db.prepare('DELETE FROM status_snapshots WHERE chat_id = ? AND message_id = ? AND tab_name = ?').run(
      chatId,
      messageId,
      blk.tabName
    );
    const id = uuidv4();
    db.prepare(
      'INSERT INTO status_snapshots (id, chat_id, message_id, sort_order, template_id, tab_name, raw_html, structured_data, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)'
    ).run(
      id,
      chatId,
      messageId,
      sortOrder,
      blk.tabName,
      finalHtml,
      blk.structuredData ? JSON.stringify(blk.structuredData) : null,
      now
    );
    const row = db.prepare('SELECT * FROM status_snapshots WHERE id = ?').get(id);
    saved.push(mapStatusSnapshotRow(row));
  }

  // Also check for MVU <StatusPlaceHolderImpl/> beautification regexes (like 深渊协奏曲's 164KB 新版状态栏!)
  for (const r of authorRegexRules) {
    if (
      r.enabled &&
      !r.promptOnly &&
      r.findRegex.includes('StatusPlaceHolderImpl') &&
      r.replaceString &&
      r.replaceString.length > 100
    ) {
      const html = unwrapCodeFenceHtml(r.replaceString);
      const tabName = r.name || 'MVU 状态栏';
      db.prepare('DELETE FROM status_snapshots WHERE chat_id = ? AND message_id = ? AND tab_name = ?').run(
        chatId,
        messageId,
        tabName
      );
      const id = uuidv4();
      db.prepare(
        'INSERT INTO status_snapshots (id, chat_id, message_id, sort_order, template_id, tab_name, raw_html, structured_data, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, ?)'
      ).run(id, chatId, messageId, sortOrder, tabName, html, now);
      const row = db.prepare('SELECT * FROM status_snapshots WHERE id = ?').get(id);
      saved.push(mapStatusSnapshotRow(row));
    }
  }

  return saved;
}

/**
 * Get the latest snapshot per tabName for a chat (automatically respects message rollbacks via FK CASCADE!).
 */
export function getLatestChatStatuses(chatId: string): StatusSnapshot[] {
  const all = db
    .prepare('SELECT * FROM status_snapshots WHERE chat_id = ? ORDER BY sort_order DESC, created_at DESC')
    .all(chatId)
    .map(mapStatusSnapshotRow);

  const byTab = new Map<string, StatusSnapshot>();
  for (const snap of all) {
    const key = snap.templateId || snap.tabName;
    if (!byTab.has(key)) {
      byTab.set(key, snap);
    }
  }
  return Array.from(byTab.values());
}

/**
 * Copy status snapshots up to cutSortOrder when branching a chat.
 */
export function copyStatusToBranch(
  parentChatId: string,
  newChatId: string,
  cutSortOrder: number,
  messageIdMap: Map<string, string>
): void {
  const snaps = db
    .prepare('SELECT * FROM status_snapshots WHERE chat_id = ? AND sort_order <= ? ORDER BY sort_order ASC')
    .all(parentChatId, cutSortOrder)
    .map(mapStatusSnapshotRow);

  for (const s of snaps) {
    const mappedMsgId = s.messageId ? messageIdMap.get(s.messageId) || null : null;
    db.prepare(
      'INSERT INTO status_snapshots (id, chat_id, message_id, sort_order, template_id, tab_name, raw_html, structured_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uuidv4(),
      newChatId,
      mappedMsgId,
      s.sortOrder,
      s.templateId,
      s.tabName,
      s.rawHtml,
      s.structuredData ? JSON.stringify(s.structuredData) : null,
      s.createdAt
    );
  }
}

function extractJsonObject(raw: string): Record<string, any> | null {
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  const slice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    try {
      return JSON.parse(slice.replace(/,\s*([}\]])/g, '$1'));
    } catch {
      return null;
    }
  }
}

const runningStatusAnalysis = new Set<string>();
export function isStatusAnalyzing(chatId: string): boolean {
  return runningStatusAnalysis.has(chatId);
}

/**
 * Run independent assistant LLM analysis for enabled `independent_llm` status templates.
 * Supports templates linked to a Lorebook (like 神秘小手机 analyzing a body tracker lorebook!).
 */
export async function analyzeChatStatuses(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
  targetAssistantMessage: ChatMessage;
  templateId?: string;
}): Promise<StatusSnapshot[]> {
  const { chatId, characterName, userName, recentMessages, targetAssistantMessage, templateId } = params;
  if (runningStatusAnalysis.has(chatId)) return [];

  runningStatusAnalysis.add(chatId);
  try {
    const chatRow = db.prepare('SELECT character_id, preset_id FROM chats WHERE id = ?').get(chatId) as
      | { character_id: string; preset_id: string | null }
      | undefined;
    let effectivePresetId = chatRow?.preset_id || null;
    if (!effectivePresetId) {
      const actP = db.prepare('SELECT id FROM presets WHERE is_active = 1 LIMIT 1').get() as { id: string } | undefined;
      effectivePresetId = actP?.id || null;
    }

    const allTemplates = getAllStatusTemplates().filter((t) => {
      if (!t.enabled || t.mode !== 'independent_llm') return false;
      if (templateId && t.id !== templateId) return false;
      if (t.scope === 'orphaned') return false;
      if (t.scope === 'character') return Boolean(chatRow && t.targetId === chatRow.character_id);
      if (t.scope === 'preset') return Boolean(effectivePresetId && t.targetId === effectivePresetId);
      return true;
    });
    if (allTemplates.length === 0) return [];

    const routerCfg = getModelRouterConfig();
    const phase2Cfg = getPhase2Config();
    const endpoint = resolveEndpoint(routerCfg, 'statusAnalysis');

    const latestDialogue = recentMessages
      .slice(-4)
      .map((m) => {
        const speaker = m.role === 'user' ? userName : characterName;
        const text = (m.swipes[m.activeSwipe] ?? '')
          .replace(/<(think(?:ing|_[^>\s]*)?|thought)>[\s\S]*?<\/\1>/gi, '')
          .trim();
        return `[${speaker}]: ${text.slice(0, 1400)}`;
      })
      .join('\n\n');

    const prevStatuses = getLatestChatStatuses(chatId);
    const results: StatusSnapshot[] = [];

    for (const tpl of allTemplates) {
      let lorebookRules = '';
      if (tpl.linkedLorebookId) {
        const lbRow = db.prepare('SELECT name, entries FROM lorebooks WHERE id = ?').get(tpl.linkedLorebookId) as any;
        if (lbRow) {
          const entries = JSON.parse(lbRow.entries || '[]') as Array<{ title: string; content: string; enabled: boolean }>;
          lorebookRules = entries
            .filter((e) => e.enabled && e.content?.trim())
            .slice(0, 12)
            .map((e) => `[${e.title}]\n${e.content.slice(0, 500)}`)
            .join('\n\n');
        }
      }

      const prevSnap = prevStatuses.find((s) => s.templateId === tpl.id);
      const userPrompt = JSON.stringify({
        previousStatus: prevSnap?.structuredData || null,
        lorebookRules: lorebookRules || undefined,
        latestDialogue,
      });

      const raw = await completeAssistantTask({
        endpoint,
        systemPrompt: `${getEffectivePrompt('status_analyze')}\n${tpl.analysisPrompt || '输出当前场景、时间、地点与主要角色状态 JSON。'}`,
        userPrompt,
        temperature: 0.15,
        maxTokens: 4096,
        retries: phase2Cfg.lorebook.autoRetryCount,
      });

      const parsed = extractJsonObject(raw);
      if (!parsed) {
        throw new Error(`状态模板「${tpl.name}」未能解析有效 JSON（返回前100字：${raw.slice(0, 100)}）`);
      }

      const now = new Date().toISOString();
      db.prepare('DELETE FROM status_snapshots WHERE chat_id = ? AND message_id = ? AND template_id = ?').run(
        chatId,
        targetAssistantMessage.id,
        tpl.id
      );
      const snapId = uuidv4();
      db.prepare(
        'INSERT INTO status_snapshots (id, chat_id, message_id, sort_order, template_id, tab_name, raw_html, structured_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        snapId,
        chatId,
        targetAssistantMessage.id,
        targetAssistantMessage.sortOrder,
        tpl.id,
        tpl.name,
        tpl.renderHtml || '',
        JSON.stringify(parsed),
        now
      );
      const row = db.prepare('SELECT * FROM status_snapshots WHERE id = ?').get(snapId);
      results.push(mapStatusSnapshotRow(row));
    }

    return results;
  } finally {
    runningStatusAnalysis.delete(chatId);
  }
}
