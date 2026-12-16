import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import {
  analyzeChatStatuses,
  detectUnknownXmlTags,
  getAllCustomTagNames,
  getAllStatusTemplates,
  getLatestChatStatuses,
  isStatusAnalyzing,
  mapStatusTemplateRow,
  saveExtractedBlocksForMessage,
} from '../services/statusEngine.js';
import { mapCharacterRow, syncEmbeddedCardRegexes } from './characters.js';
import { mapPersonaRow } from './personas.js';
import { mapRegexRow } from './regex.js';
import { mapLorebookRow } from './lorebooks.js';
import {
  applyMvuUpdateBlock,
  extractInitialVariablesFromLorebooks,
  getLatestChatVariables,
  saveChatVariablesSnapshot,
} from '../services/mvuEngine.js';
import type { ChatMessage } from '../types/models.js';

export const statusRouter = Router();

// --- Status Templates CRUD ---
statusRouter.get('/templates', (_req, res) => {
  res.json({ templates: getAllStatusTemplates(), customTags: getAllCustomTagNames() });
});

statusRouter.post('/templates', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  const scope = b.scope === 'character' || b.scope === 'preset' ? b.scope : 'global';
  const targetId = scope === 'global' ? null : b.targetId || null;
  db.prepare(
    `INSERT INTO status_templates (
      id, name, description, mode, tag_patterns, linked_lorebook_id, analysis_prompt, render_html, enabled, scope, target_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    String(b.name || '新状态栏模板').trim(),
    String(b.description || ''),
    b.mode === 'extract_from_chat' ? 'extract_from_chat' : 'independent_llm',
    JSON.stringify(Array.isArray(b.tagPatterns) ? b.tagPatterns : []),
    b.linkedLorebookId || null,
    String(b.analysisPrompt || ''),
    String(b.renderHtml || ''),
    b.enabled !== false ? 1 : 0,
    scope,
    targetId,
    now,
    now
  );
  const row = db.prepare('SELECT * FROM status_templates WHERE id = ?').get(id);
  res.status(201).json(mapStatusTemplateRow(row));
});

statusRouter.put('/templates/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM status_templates WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '状态模板不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  const nextScope =
    b.scope === 'global' || b.scope === 'character' || b.scope === 'preset' || b.scope === 'orphaned'
      ? b.scope
      : existing.scope || 'global';
  const nextTargetId =
    nextScope === 'global' || nextScope === 'orphaned'
      ? null
      : b.targetId !== undefined
        ? b.targetId
        : existing.target_id || null;
  const nextEnabled =
    nextScope === 'orphaned' ? 0 : b.enabled !== undefined ? (b.enabled ? 1 : 0) : existing.enabled;
  const nextLegacyInfo = nextScope === 'orphaned' ? existing.legacy_info ?? null : null;
  db.prepare(
    `UPDATE status_templates SET
      name = ?, description = ?, mode = ?, tag_patterns = ?, linked_lorebook_id = ?,
      analysis_prompt = ?, render_html = ?, enabled = ?, scope = ?, target_id = ?, legacy_info = ?, updated_at = ?
    WHERE id = ?`
  ).run(
    b.name ?? existing.name,
    b.description ?? existing.description,
    b.mode ?? existing.mode,
    Array.isArray(b.tagPatterns) ? JSON.stringify(b.tagPatterns) : existing.tag_patterns,
    b.linkedLorebookId !== undefined ? b.linkedLorebookId : existing.linked_lorebook_id,
    b.analysisPrompt ?? existing.analysis_prompt,
    b.renderHtml ?? existing.render_html,
    nextEnabled,
    nextScope,
    nextTargetId,
    nextLegacyInfo,
    now,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM status_templates WHERE id = ?').get(req.params.id);
  res.json(mapStatusTemplateRow(row));
});

statusRouter.delete('/templates/:id', (req, res) => {
  db.prepare('DELETE FROM status_templates WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function loadAuthorRegexAndSyncMvu(chatId: string) {
  const chatRow = db.prepare('SELECT character_id, active_lorebook_ids FROM chats WHERE id = ?').get(chatId) as any;
  if (!chatRow) return { authorRegexRules: [], statData: {} };

  const charRow = db.prepare('SELECT id, raw_card_json, linked_lorebook_ids FROM characters WHERE id = ?').get(chatRow.character_id) as any;
  if (charRow) {
    // Auto-sync embedded card regexes if none exist yet for this character!
    const existingCount = (
      db.prepare("SELECT COUNT(*) as c FROM regex_rules WHERE scope = 'character' AND target_id = ?").get(charRow.id) as { c: number }
    ).c;
    if (existingCount === 0 && charRow.raw_card_json) {
      syncEmbeddedCardRegexes(charRow.id, charRow.raw_card_json);
    }
  }

  const authorRegexRules = db
    .prepare("SELECT * FROM regex_rules WHERE scope = 'global' OR (scope = 'character' AND target_id = ?)")
    .all(chatRow.character_id)
    .map(mapRegexRow);

  // Ensure initial [InitVar] variables exist for MVU cards
  let statData = getLatestChatVariables(chatId);
  if (Object.keys(statData).length === 0) {
    const lbIds = new Set<string>([
      ...JSON.parse(chatRow.active_lorebook_ids || '[]'),
      ...(charRow ? JSON.parse(charRow.linked_lorebook_ids || '[]') : []),
    ]);
    if (lbIds.size > 0) {
      const allLbs = db.prepare('SELECT * FROM lorebooks').all().map(mapLorebookRow).filter((lb) => lbIds.has(lb.id));
      const initVars = extractInitialVariablesFromLorebooks(allLbs);
      if (Object.keys(initVars).length > 0) {
        saveChatVariablesSnapshot(chatId, null, -1, initVars);
        statData = initVars;
      }
    }
  }

  return { authorRegexRules, statData };
}

// --- Chat Status Snapshots ---
statusRouter.get('/chat/:chatId', (req, res) => {
  const chatId = req.params.chatId;
  const { authorRegexRules, statData } = loadAuthorRegexAndSyncMvu(chatId);

  const latestMsg = db
    .prepare("SELECT * FROM messages WHERE chat_id = ? AND role = 'assistant' ORDER BY sort_order DESC LIMIT 1")
    .get(chatId) as any;

  let detectedTags: string[] = [];
  let currentStatData = statData;
  if (latestMsg) {
    const swipes: string[] = JSON.parse(latestMsg.swipes || '[]');
    const text = swipes[Number(latestMsg.active_swipe || 0)] || '';
    detectedTags = detectUnknownXmlTags(text);
    const mvuRes = applyMvuUpdateBlock(currentStatData, text);
    if (mvuRes.changed) {
      saveChatVariablesSnapshot(chatId, latestMsg.id, Number(latestMsg.sort_order), mvuRes.nextStatData);
      currentStatData = mvuRes.nextStatData;
    }
    saveExtractedBlocksForMessage(chatId, latestMsg.id, Number(latestMsg.sort_order), text, authorRegexRules);
  }

  const statuses = getLatestChatStatuses(chatId);
  res.json({
    statuses,
    statData: currentStatData,
    analyzing: isStatusAnalyzing(chatId),
    customTags: getAllCustomTagNames(),
    detectedTags,
  });
});

// Rescan latest assistant message after user updates custom extract tags
statusRouter.post('/chat/:chatId/rescan', (req, res) => {
  const chatId = req.params.chatId;
  const { authorRegexRules, statData } = loadAuthorRegexAndSyncMvu(chatId);
  const latestMsg = db
    .prepare("SELECT * FROM messages WHERE chat_id = ? AND role = 'assistant' ORDER BY sort_order DESC LIMIT 1")
    .get(chatId) as any;

  let detectedTags: string[] = [];
  if (latestMsg) {
    const swipes: string[] = JSON.parse(latestMsg.swipes || '[]');
    const text = swipes[Number(latestMsg.active_swipe || 0)] || '';
    detectedTags = detectUnknownXmlTags(text);
    db.prepare('DELETE FROM status_snapshots WHERE chat_id = ? AND message_id = ? AND template_id IS NULL').run(
      chatId,
      latestMsg.id
    );
    saveExtractedBlocksForMessage(chatId, latestMsg.id, Number(latestMsg.sort_order), text, authorRegexRules);
  }
  res.json({
    statuses: getLatestChatStatuses(chatId),
    statData,
    customTags: getAllCustomTagNames(),
    detectedTags,
  });
});

// Trigger independent LLM analysis for enabled status templates (or one specific templateId)
statusRouter.post('/chat/:chatId/analyze', async (req, res) => {
  try {
    const chatId = req.params.chatId;
    const templateId = req.body?.templateId as string | undefined;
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
      res.status(400).json({ error: '当前对话还没有可供分析的角色回复' });
      return;
    }

    // Also re-extract any inline status blocks from the latest message
    const latestText = targetAssistant.swipes[targetAssistant.activeSwipe] || '';
    saveExtractedBlocksForMessage(chatId, targetAssistant.id, targetAssistant.sortOrder, latestText);

    const created = await analyzeChatStatuses({
      chatId,
      characterName: character?.name || '角色',
      userName,
      recentMessages: messages,
      targetAssistantMessage: targetAssistant,
      templateId,
    });

    res.json({ updatedCount: created.length, statuses: getLatestChatStatuses(chatId) });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '独立状态分析失败' });
  }
});
