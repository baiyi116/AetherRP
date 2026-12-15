import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import {
  extractTurnMemory,
  getChatMemory,
  isMemoryExtracting,
  mapMemoryEntityRow,
  mapMemoryEventRow,
} from '../services/memoryEngine.js';
import { mapCharacterRow } from './characters.js';
import { mapPersonaRow } from './personas.js';
import type { ChatMessage } from '../types/models.js';

export const memoryRouter = Router();

memoryRouter.get('/:chatId', (req, res) => {
  const data = getChatMemory(req.params.chatId);
  res.json({ ...data, extracting: isMemoryExtracting(req.params.chatId) });
});

// Manually trigger memory extraction on the latest assistant turn
memoryRouter.post('/:chatId/extract', async (req, res) => {
  try {
    const chatId = req.params.chatId;
    const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId) as any;
    if (!chatRow) {
      res.status(404).json({ error: '对话不存在' });
      return;
    }
    const charRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(chatRow.character_id);
    const character = charRow ? mapCharacterRow(charRow) : null;

    let userName = '用户';
    const pRow = chatRow.persona_id
      ? db.prepare('SELECT * FROM personas WHERE id = ?').get(chatRow.persona_id)
      : db.prepare('SELECT * FROM personas ORDER BY is_default DESC, created_at ASC LIMIT 1').get();
    if (pRow) userName = mapPersonaRow(pRow).name;

    const msgRows = db
      .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
      .all(chatId) as any[];
    const messages: ChatMessage[] = msgRows.map((r) => ({
      id: r.id,
      chatId: r.chat_id,
      role: r.role,
      swipes: JSON.parse(r.swipes || '[]'),
      activeSwipe: Number(r.active_swipe || 0),
      sortOrder: Number(r.sort_order),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const targetAssistant = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!targetAssistant) {
      res.status(400).json({ error: '当前对话还没有可供提炼的角色回复' });
      return;
    }

    const result = await extractTurnMemory({
      chatId,
      characterName: character?.name || '角色',
      userName,
      recentMessages: messages,
      targetAssistantMessage: targetAssistant,
    });

    res.json({ ...result, memory: getChatMemory(chatId) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '记忆提炼失败' });
  }
});

// Event CRUD
memoryRouter.post('/:chatId/events', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO memory_events (id, chat_id, message_id, sort_order, time_label, location, participants, summary, foreshadowing, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id,
    req.params.chatId,
    b.messageId || null,
    Number(b.sortOrder ?? 9999),
    String(b.timeLabel || ''),
    String(b.location || ''),
    JSON.stringify(Array.isArray(b.participants) ? b.participants : []),
    String(b.summary || ''),
    String(b.foreshadowing || ''),
    now
  );
  const row = db.prepare('SELECT * FROM memory_events WHERE id = ?').get(id);
  res.status(201).json(mapMemoryEventRow(row));
});

memoryRouter.put('/:chatId/events/:eventId', (req, res) => {
  const existing = db
    .prepare('SELECT * FROM memory_events WHERE id = ? AND chat_id = ?')
    .get(req.params.eventId, req.params.chatId) as any;
  if (!existing) {
    res.status(404).json({ error: '事件记录不存在' });
    return;
  }
  const b = req.body || {};
  db.prepare(
    'UPDATE memory_events SET time_label = ?, location = ?, participants = ?, summary = ?, foreshadowing = ? WHERE id = ?'
  ).run(
    b.timeLabel ?? existing.time_label,
    b.location ?? existing.location,
    Array.isArray(b.participants) ? JSON.stringify(b.participants) : existing.participants,
    b.summary ?? existing.summary,
    b.foreshadowing ?? existing.foreshadowing,
    req.params.eventId
  );
  const row = db.prepare('SELECT * FROM memory_events WHERE id = ?').get(req.params.eventId);
  res.json(mapMemoryEventRow(row));
});

memoryRouter.delete('/:chatId/events/:eventId', (req, res) => {
  db.prepare('DELETE FROM memory_events WHERE id = ? AND chat_id = ?').run(req.params.eventId, req.params.chatId);
  res.json({ ok: true });
});

// Entity CRUD
memoryRouter.post('/:chatId/entities', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  const category = ['character', 'item', 'location', 'foreshadow', 'other'].includes(b.category)
    ? b.category
    : 'character';
  const name = String(b.name || '新实体').trim();
  const attrs = b.attributes && typeof b.attributes === 'object' ? b.attributes : {};
  const knownBy = Array.isArray(b.knownBy) ? b.knownBy.map(String).filter(Boolean) : [];

  db.prepare(
    'INSERT OR REPLACE INTO memory_entities (id, chat_id, category, name, attributes, known_by, last_message_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)'
  ).run(id, req.params.chatId, category, name, JSON.stringify(attrs), JSON.stringify(knownBy), now);
  const row = db
    .prepare('SELECT * FROM memory_entities WHERE chat_id = ? AND category = ? AND name = ?')
    .get(req.params.chatId, category, name);
  res.status(201).json(mapMemoryEntityRow(row));
});

memoryRouter.put('/:chatId/entities/:entityId', (req, res) => {
  const existing = db
    .prepare('SELECT * FROM memory_entities WHERE id = ? AND chat_id = ?')
    .get(req.params.entityId, req.params.chatId) as any;
  if (!existing) {
    res.status(404).json({ error: '实体不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare('UPDATE memory_entities SET category = ?, name = ?, attributes = ?, known_by = ?, updated_at = ? WHERE id = ?').run(
    b.category ?? existing.category,
    b.name ?? existing.name,
    b.attributes ? JSON.stringify(b.attributes) : existing.attributes,
    Array.isArray(b.knownBy) ? JSON.stringify(b.knownBy.map(String).filter(Boolean)) : existing.known_by || '[]',
    now,
    req.params.entityId
  );
  const row = db.prepare('SELECT * FROM memory_entities WHERE id = ?').get(req.params.entityId);
  res.json(mapMemoryEntityRow(row));
});

memoryRouter.delete('/:chatId/entities/:entityId', (req, res) => {
  db.prepare('DELETE FROM memory_entities WHERE id = ? AND chat_id = ?').run(req.params.entityId, req.params.chatId);
  res.json({ ok: true });
});

// Promote an entity (e.g. a cool NPC) into a chat-exclusive Lorebook bound ONLY to this chat!
memoryRouter.post('/:chatId/entities/:entityId/promote-lorebook', (req, res) => {
  const { chatId, entityId } = req.params;
  const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId) as any;
  const entRow = db.prepare('SELECT * FROM memory_entities WHERE id = ? AND chat_id = ?').get(entityId, chatId) as any;
  if (!chatRow || !entRow) {
    res.status(404).json({ error: '对话或实体不存在' });
    return;
  }

  const ent = mapMemoryEntityRow(entRow);
  const exclusiveBookName = `【对话专属】${chatRow.title} 衍生设定集`;
  const now = new Date().toISOString();

  // Check if this chat already has its exclusive lorebook
  const activeLbIds: string[] = JSON.parse(chatRow.active_lorebook_ids || '[]');
  let targetLb = db.prepare('SELECT * FROM lorebooks WHERE name = ? LIMIT 1').get(exclusiveBookName) as any;

  const attrsText = Object.entries(ent.attributes || {})
    .map(([k, v]) => `- ${k}：${v}`)
    .join('\n');
  const newEntry = {
    uid: `npc_${Date.now()}`,
    title: ent.name,
    keys: [ent.name],
    secondaryKeys: [],
    content: `[衍生实体档案: ${ent.name}]\n分类：${ent.category}\n${attrsText}`,
    summary: `${ent.name}（对话中衍生的${ent.category}设定）`,
    enabled: true,
    constant: false,
    selective: false,
    order: 100,
    position: 'after_char',
    depth: 4,
    role: 'system',
    probability: 100,
    excludeRecursion: false,
  };

  let lorebookId: string;
  if (targetLb) {
    lorebookId = targetLb.id;
    const entries = JSON.parse(targetLb.entries || '[]');
    const idx = entries.findIndex((e: any) => e.title === ent.name);
    if (idx >= 0) entries[idx] = { ...entries[idx], content: newEntry.content, summary: newEntry.summary };
    else entries.push(newEntry);
    db.prepare('UPDATE lorebooks SET entries = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(entries), now, lorebookId);
  } else {
    lorebookId = uuidv4();
    db.prepare(
      'INSERT INTO lorebooks (id, name, description, enabled_global, tags, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
    ).run(
      lorebookId,
      exclusiveBookName,
      `由对话「${chatRow.title}」沉淀生成的专属衍生世界书，仅绑定当前对话，不污染其他对话。`,
      JSON.stringify(['对话专属', '衍生NPC']),
      JSON.stringify([newEntry]),
      now,
      now
    );
  }

  if (!activeLbIds.includes(lorebookId)) {
    activeLbIds.push(lorebookId);
    db.prepare('UPDATE chats SET active_lorebook_ids = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(activeLbIds),
      now,
      chatId
    );
  }

  res.json({ ok: true, lorebookId, lorebookName: exclusiveBookName, entityName: ent.name });
});
