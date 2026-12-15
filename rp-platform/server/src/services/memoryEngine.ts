import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { completeAssistantTask, resolveEndpoint } from './llmClient.js';
import { getEffectivePrompt } from './promptRegistry.js';
import type { ChatMessage, MemoryEntity, MemoryEvent } from '../types/models.js';

export function mapMemoryEventRow(row: any): MemoryEvent {
  return {
    id: row.id,
    chatId: row.chat_id,
    messageId: row.message_id,
    sortOrder: Number(row.sort_order),
    timeLabel: row.time_label || '',
    location: row.location || '',
    participants: JSON.parse(row.participants || '[]'),
    summary: row.summary || '',
    foreshadowing: row.foreshadowing || '',
    createdAt: row.created_at,
  };
}

export function mapMemoryEntityRow(row: any): MemoryEntity {
  return {
    id: row.id,
    chatId: row.chat_id,
    category: row.category || 'other',
    name: row.name,
    attributes: JSON.parse(row.attributes || '{}'),
    knownBy: JSON.parse(row.known_by || '[]'),
    lastMessageId: row.last_message_id,
    updatedAt: row.updated_at,
  };
}

export function getChatMemory(chatId: string): { events: MemoryEvent[]; entities: MemoryEntity[] } {
  const events = db
    .prepare('SELECT * FROM memory_events WHERE chat_id = ? ORDER BY sort_order ASC, created_at ASC')
    .all(chatId)
    .map(mapMemoryEventRow);
  const entities = db
    .prepare('SELECT * FROM memory_entities WHERE chat_id = ? ORDER BY category ASC, updated_at DESC')
    .all(chatId)
    .map(mapMemoryEntityRow);
  return { events, entities };
}

function saveEntitySnapshot(chatId: string, messageId: string, sortOrder: number): void {
  const current = db.prepare('SELECT * FROM memory_entities WHERE chat_id = ?').all(chatId).map(mapMemoryEntityRow);
  db.prepare('DELETE FROM memory_entity_snapshots WHERE chat_id = ? AND message_id = ?').run(chatId, messageId);
  db.prepare(
    'INSERT INTO memory_entity_snapshots (id, chat_id, message_id, sort_order, entities_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(uuidv4(), chatId, messageId, sortOrder, JSON.stringify(current), new Date().toISOString());
}

/**
 * Restore memory_entities to the latest remaining message snapshot after a message delete/truncate.
 */
export function restoreEntitiesAfterRollback(chatId: string): void {
  const latestSnap = db
    .prepare('SELECT entities_json FROM memory_entity_snapshots WHERE chat_id = ? ORDER BY sort_order DESC LIMIT 1')
    .get(chatId) as { entities_json: string } | undefined;

  if (!latestSnap) {
    // If all message snapshots were deleted, only clear entities that were linked to messages
    db.prepare('DELETE FROM memory_entities WHERE chat_id = ? AND last_message_id IS NOT NULL').run(chatId);
    return;
  }

  const restored: MemoryEntity[] = JSON.parse(latestSnap.entities_json || '[]');
  db.prepare('DELETE FROM memory_entities WHERE chat_id = ?').run(chatId);
  for (const ent of restored) {
    db.prepare(
      'INSERT INTO memory_entities (id, chat_id, category, name, attributes, known_by, last_message_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      ent.id || uuidv4(),
      chatId,
      ent.category,
      ent.name,
      JSON.stringify(ent.attributes || {}),
      JSON.stringify(ent.knownBy || []),
      ent.lastMessageId,
      ent.updatedAt || new Date().toISOString()
    );
  }
}

/**
 * Copy memory_events and memory_entities when branching a chat up to cutSortOrder.
 */
export function copyMemoryToBranch(
  parentChatId: string,
  newChatId: string,
  cutSortOrder: number,
  messageIdMap: Map<string, string>
): void {
  const now = new Date().toISOString();
  const parentEvents = db
    .prepare('SELECT * FROM memory_events WHERE chat_id = ? AND sort_order <= ? ORDER BY sort_order ASC')
    .all(parentChatId, cutSortOrder)
    .map(mapMemoryEventRow);

  for (const ev of parentEvents) {
    const mappedMsgId = ev.messageId ? messageIdMap.get(ev.messageId) || null : null;
    db.prepare(
      'INSERT INTO memory_events (id, chat_id, message_id, sort_order, time_label, location, participants, summary, foreshadowing, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uuidv4(),
      newChatId,
      mappedMsgId,
      ev.sortOrder,
      ev.timeLabel,
      ev.location,
      JSON.stringify(ev.participants),
      ev.summary,
      ev.foreshadowing,
      ev.createdAt || now
    );
  }

  // Prefer the exact entity snapshot at or before cutSortOrder so branch inherits exact state!
  const snap = db
    .prepare(
      'SELECT entities_json FROM memory_entity_snapshots WHERE chat_id = ? AND sort_order <= ? ORDER BY sort_order DESC LIMIT 1'
    )
    .get(parentChatId, cutSortOrder) as { entities_json: string } | undefined;

  const entitiesToCopy: MemoryEntity[] = snap
    ? JSON.parse(snap.entities_json || '[]')
    : db.prepare('SELECT * FROM memory_entities WHERE chat_id = ?').all(parentChatId).map(mapMemoryEntityRow);

  for (const ent of entitiesToCopy) {
    const mappedMsgId = ent.lastMessageId ? messageIdMap.get(ent.lastMessageId) || null : null;
    db.prepare(
      'INSERT OR REPLACE INTO memory_entities (id, chat_id, category, name, attributes, known_by, last_message_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(
      uuidv4(),
      newChatId,
      ent.category,
      ent.name,
      JSON.stringify(ent.attributes || {}),
      JSON.stringify(ent.knownBy || []),
      mappedMsgId,
      now
    );
  }
}

function extractJsonObject(raw: string): Record<string, any> | null {
  // Prefer fenced ```json ... ``` block if present
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  const slice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    // Fallback: remove trailing commas before } or ]
    try {
      const cleaned = slice.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(cleaned);
    } catch {
      return null;
    }
  }
}

// Track background extraction status per chat so UI can show a subtle indicator
const runningExtractions = new Set<string>();
export function isMemoryExtracting(chatId: string): boolean {
  return runningExtractions.has(chatId);
}

/**
 * Dual-Track Async Extraction:
 * Reads the latest exchange + existing entities summary, asks the assistant LLM for:
 * 1) A concise objective Event Ledger entry bound to assistantMessage.id
 * 2) Incremental JSON patches to living entities (character / item / location / foreshadow)
 */
export async function extractTurnMemory(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
  targetAssistantMessage: ChatMessage;
}): Promise<{ event: MemoryEvent | null; patchedCount: number }> {
  const { chatId, characterName, userName, recentMessages, targetAssistantMessage } = params;
  if (runningExtractions.has(chatId)) {
    return { event: null, patchedCount: 0 };
  }

  runningExtractions.add(chatId);
  try {
    const routerCfg = getModelRouterConfig();
    const phase2Cfg = getPhase2Config();
    const endpoint = resolveEndpoint(routerCfg, 'memoryLedger');

    const existingEntities = db
      .prepare('SELECT * FROM memory_entities WHERE chat_id = ? ORDER BY updated_at DESC LIMIT 30')
      .all(chatId)
      .map(mapMemoryEntityRow);

    const dialogueSnippet = recentMessages
      .slice(-4)
      .map((m) => {
        const speaker = m.role === 'user' ? userName : characterName;
        const text = (m.swipes[m.activeSwipe] ?? '').replace(/<(think(?:ing|_[^>\s]*)?|thought)>[\s\S]*?<\/\1>/gi, '').trim();
        return `[${speaker}]: ${text.slice(0, 1200)}`;
      })
      .join('\n\n');

    const userPrompt = JSON.stringify({
      existingEntities: existingEntities.map((e) => ({
        category: e.category,
        name: e.name,
        attributes: e.attributes,
      })),
      latestExchange: dialogueSnippet,
    });

    const raw = await completeAssistantTask({
      endpoint,
      systemPrompt: getEffectivePrompt('memory_extract'),
      userPrompt,
      temperature: 0.15,
      maxTokens: 4096,
      retries: phase2Cfg.lorebook.autoRetryCount,
    });

    const parsed = extractJsonObject(raw);
    if (!parsed) {
      throw new Error(`副手模型未返回有效 JSON 格式的记忆数据（原始返回前120字：${raw.slice(0, 120) || '空响应'}）`);
    }

    const now = new Date().toISOString();
    let createdEvent: MemoryEvent | null = null;

    // Track A: Save objective Event Ledger bound to targetAssistantMessage.id
    if (parsed.event && typeof parsed.event.summary === 'string' && parsed.event.summary.trim()) {
      // Replace any previous event for the same messageId (e.g. after Swipe/re-extract)
      db.prepare('DELETE FROM memory_events WHERE chat_id = ? AND message_id = ?').run(chatId, targetAssistantMessage.id);
      const evId = uuidv4();
      const participants = Array.isArray(parsed.event.participants)
        ? parsed.event.participants.map(String).filter(Boolean)
        : [];
      db.prepare(
        'INSERT INTO memory_events (id, chat_id, message_id, sort_order, time_label, location, participants, summary, foreshadowing, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        evId,
        chatId,
        targetAssistantMessage.id,
        targetAssistantMessage.sortOrder,
        String(parsed.event.timeLabel || ''),
        String(parsed.event.location || ''),
        JSON.stringify(participants),
        String(parsed.event.summary).trim(),
        String(parsed.event.foreshadowing || ''),
        now
      );
      const row = db.prepare('SELECT * FROM memory_events WHERE id = ?').get(evId);
      createdEvent = mapMemoryEventRow(row);
    }

    // Track B: Apply Incremental Patches to Living Entity Store
    let patchedCount = 0;
    const patches = Array.isArray(parsed.entityPatches) ? parsed.entityPatches : [];
    for (const p of patches) {
      if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
      const category = ['character', 'item', 'location', 'foreshadow', 'other'].includes(p.category)
        ? p.category
        : 'other';
      const name = p.name.trim();

      if (p.op === 'delete') {
        db.prepare('DELETE FROM memory_entities WHERE chat_id = ? AND category = ? AND name = ?').run(
          chatId,
          category,
          name
        );
        patchedCount++;
        continue;
      }

      const existing = db
        .prepare('SELECT * FROM memory_entities WHERE chat_id = ? AND category = ? AND name = ?')
        .get(chatId, category, name) as any;

      const incomingChanges =
        p.changes && typeof p.changes === 'object' && !Array.isArray(p.changes) ? p.changes : {};

      const incomingKnownBy: string[] | null = Array.isArray(p.knownBy)
        ? p.knownBy.map(String).map((s: string) => s.trim()).filter(Boolean)
        : null;

      if (existing) {
        const mergedAttrs: Record<string, string> = { ...JSON.parse(existing.attributes || '{}') };
        for (const [k, v] of Object.entries(incomingChanges)) {
          if (v === null || v === '') delete mergedAttrs[k];
          else mergedAttrs[k] = String(v);
        }
        const nextKnownBy = incomingKnownBy !== null ? incomingKnownBy : JSON.parse(existing.known_by || '[]');
        db.prepare(
          'UPDATE memory_entities SET attributes = ?, known_by = ?, last_message_id = ?, updated_at = ? WHERE id = ?'
        ).run(JSON.stringify(mergedAttrs), JSON.stringify(nextKnownBy), targetAssistantMessage.id, now, existing.id);
      } else {
        const cleanAttrs: Record<string, string> = {};
        for (const [k, v] of Object.entries(incomingChanges)) {
          if (v !== null && v !== '') cleanAttrs[k] = String(v);
        }
        db.prepare(
          'INSERT INTO memory_entities (id, chat_id, category, name, attributes, known_by, last_message_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
        ).run(
          uuidv4(),
          chatId,
          category,
          name,
          JSON.stringify(cleanAttrs),
          JSON.stringify(incomingKnownBy || []),
          targetAssistantMessage.id,
          now
        );
      }
      patchedCount++;
    }

    // Save rollback snapshot bound to this message!
    saveEntitySnapshot(chatId, targetAssistantMessage.id, targetAssistantMessage.sortOrder);

    return { event: createdEvent, patchedCount };
  } finally {
    runningExtractions.delete(chatId);
  }
}

/**
 * Build scene-relevant memory injection text for the main LLM prompt.
 */
export function buildMemoryPromptBlock(params: {
  chatId: string;
  recentText: string;
  maxEvents: number;
  maxEntities: number;
}): string {
  const { chatId, recentText, maxEvents, maxEntities } = params;
  const { events, entities } = getChatMemory(chatId);
  if (events.length === 0 && entities.length === 0) return '';

  const parts: string[] = [];

  if (events.length > 0) {
    const selectedEvents = events.slice(-maxEvents);
    const lines = selectedEvents.map((ev, i) => {
      const meta = [ev.timeLabel, ev.location].filter(Boolean).join(' · ');
      const people = ev.participants.length > 0 ? `[仅在场知情者: ${ev.participants.join('、')}] ` : '';
      const f = ev.foreshadowing ? ` (伏笔: ${ev.foreshadowing})` : '';
      return `${i + 1}. ${meta ? `(${meta}) ` : ''}${people}${ev.summary}${f}`;
    });
    parts.push(`[客观事件账本 — 严格遵守信息隔离，未在场角色不得知晓该事件]\n${lines.join('\n')}`);
  }

  if (entities.length > 0) {
    const lowerRecent = recentText.toLowerCase();
    // Prioritize: foreshadowing + entities mentioned in recent dialogue + recently updated
    const scored = entities.map((e, idx) => {
      let priority = 0;
      if (e.category === 'foreshadow') priority += 3;
      if (lowerRecent.includes(e.name.toLowerCase())) priority += 5;
      if (e.category === 'character') priority += 1;
      return { e, priority, idx };
    });
    scored.sort((a, b) => b.priority - a.priority || a.idx - b.idx);
    const picked = scored.slice(0, maxEntities).map((s) => s.e);

    const catLabel: Record<string, string> = {
      character: '人物',
      item: '物品',
      location: '地点',
      foreshadow: '伏笔',
      other: '其他',
    };
    const lines = picked.map((e) => {
      const attrs = Object.entries(e.attributes)
        .map(([k, v]) => `${k}: ${v}`)
        .join('；');
      const fog = e.knownBy && e.knownBy.length > 0 ? ` [仅知情者: ${e.knownBy.join('、')}]` : '';
      return `- [${catLabel[e.category] || e.category}] ${e.name}${fog}${attrs ? ` — ${attrs}` : ''}`;
    });
    parts.push(`[当前相关实体与伏笔 — 标注“仅知情者”的秘密不得被其他角色知晓]\n${lines.join('\n')}`);
  }

  return parts.join('\n\n');
}
