import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import {
  executeAgentActions,
  mapAgentProfileRow,
  planAgentTurn,
  seedBuiltinAgentProfiles,
  type AgentAction,
  type AgentChatTurn,
} from '../services/agentEngine.js';
import type { AgentSession, AgentSessionMessage, AgentToolGroup } from '../types/models.js';

export const agentRouter = Router();

// Ensure 4 built-in specialized profiles exist
seedBuiltinAgentProfiles();

function safeJson<T>(raw: any, fallback: T): T {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function mapSessionRow(row: any): AgentSession {
  return {
    id: row.id,
    title: row.title || '新管家会话',
    profileId: row.profile_id || 'builtin-general',
    modelTarget: row.model_target === 'main' ? 'main' : 'assistant',
    pinnedCharacterIds: safeJson<string[]>(row.pinned_character_ids, []),
    pinnedLorebookIds: safeJson<string[]>(row.pinned_lorebook_ids, []),
    pinnedPresetIds: safeJson<string[]>(row.pinned_preset_ids, []),
    messages: safeJson<AgentSessionMessage[]>(row.messages_json, []),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const VALID_GROUPS: Set<string> = new Set([
  'characters',
  'lorebooks',
  'presets',
  'regex',
  'settings',
  'scripts',
  'plugins',
]);

function normalizeToolGroups(raw: any): AgentToolGroup[] {
  if (!Array.isArray(raw)) return ['characters', 'lorebooks', 'presets', 'regex', 'settings', 'scripts', 'plugins'];
  return raw.filter((g): g is AgentToolGroup => typeof g === 'string' && VALID_GROUPS.has(g));
}

// ==================== PROFILES ====================
agentRouter.get('/profiles', (_req, res) => {
  seedBuiltinAgentProfiles();
  const rows = db.prepare('SELECT * FROM agent_profiles ORDER BY is_builtin DESC, updated_at DESC').all();
  res.json(rows.map(mapAgentProfileRow));
});

agentRouter.post('/profiles', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO agent_profiles (id, name, icon, description, system_prompt, enabled_tool_groups, is_builtin, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    id,
    String(b.name || '自定义管家预设').trim() || '自定义管家预设',
    String(b.icon || '✨').slice(0, 4),
    String(b.description || ''),
    String(b.systemPrompt || ''),
    JSON.stringify(normalizeToolGroups(b.enabledToolGroups)),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM agent_profiles WHERE id = ?').get(id);
  res.status(201).json(mapAgentProfileRow(row));
});

agentRouter.put('/profiles/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM agent_profiles WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: 'Agent 预设不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE agent_profiles SET name = ?, icon = ?, description = ?, system_prompt = ?, enabled_tool_groups = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    b.name !== undefined ? String(b.name) : existing.name,
    b.icon !== undefined ? String(b.icon).slice(0, 4) : existing.icon,
    b.description !== undefined ? String(b.description) : existing.description,
    b.systemPrompt !== undefined ? String(b.systemPrompt) : existing.system_prompt,
    b.enabledToolGroups !== undefined
      ? JSON.stringify(normalizeToolGroups(b.enabledToolGroups))
      : existing.enabled_tool_groups,
    now,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM agent_profiles WHERE id = ?').get(req.params.id);
  res.json(mapAgentProfileRow(row));
});

agentRouter.delete('/profiles/:id', (req, res) => {
  const existing = db.prepare('SELECT is_builtin FROM agent_profiles WHERE id = ?').get(req.params.id) as any;
  if (existing?.is_builtin) {
    res.status(400).json({ error: '内置专精预设不可删除，但可以直接编辑其提示词和工具组' });
    return;
  }
  db.prepare('DELETE FROM agent_profiles WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== SESSIONS ====================
agentRouter.get('/sessions', (_req, res) => {
  const rows = db.prepare('SELECT * FROM agent_sessions ORDER BY updated_at DESC').all();
  res.json(rows.map(mapSessionRow));
});

agentRouter.post('/sessions', (req, res) => {
  const b = req.body || {};
  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO agent_sessions (
      id, title, profile_id, model_target, pinned_character_ids, pinned_lorebook_ids, pinned_preset_ids, messages_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
  ).run(
    id,
    String(b.title || '新管家会话').trim() || '新管家会话',
    String(b.profileId || 'builtin-general'),
    b.modelTarget === 'main' ? 'main' : 'assistant',
    JSON.stringify(Array.isArray(b.pinnedCharacterIds) ? b.pinnedCharacterIds : []),
    JSON.stringify(Array.isArray(b.pinnedLorebookIds) ? b.pinnedLorebookIds : []),
    JSON.stringify(Array.isArray(b.pinnedPresetIds) ? b.pinnedPresetIds : []),
    now,
    now
  );
  const row = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(id);
  res.status(201).json(mapSessionRow(row));
});

agentRouter.put('/sessions/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '管家会话不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE agent_sessions SET
      title = ?, profile_id = ?, model_target = ?, pinned_character_ids = ?, pinned_lorebook_ids = ?, pinned_preset_ids = ?,
      messages_json = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    b.title !== undefined ? String(b.title) : existing.title,
    b.profileId !== undefined ? String(b.profileId) : existing.profile_id,
    b.modelTarget !== undefined ? (b.modelTarget === 'main' ? 'main' : 'assistant') : existing.model_target,
    b.pinnedCharacterIds !== undefined ? JSON.stringify(b.pinnedCharacterIds) : existing.pinned_character_ids,
    b.pinnedLorebookIds !== undefined ? JSON.stringify(b.pinnedLorebookIds) : existing.pinned_lorebook_ids,
    b.pinnedPresetIds !== undefined ? JSON.stringify(b.pinnedPresetIds) : existing.pinned_preset_ids || '[]',
    b.messages !== undefined ? JSON.stringify(b.messages) : existing.messages_json,
    now,
    req.params.id
  );
  const row = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(req.params.id);
  res.json(mapSessionRow(row));
});

agentRouter.post('/sessions/:id/clear', (req, res) => {
  const existing = db.prepare('SELECT id FROM agent_sessions WHERE id = ?').get(req.params.id);
  if (!existing) {
    res.status(404).json({ error: '管家会话不存在' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare("UPDATE agent_sessions SET messages_json = '[]', updated_at = ? WHERE id = ?").run(now, req.params.id);
  const row = db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(req.params.id);
  res.json(mapSessionRow(row));
});

agentRouter.delete('/sessions/:id', (req, res) => {
  db.prepare('DELETE FROM agent_sessions WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ==================== PLAN & EXECUTE ====================
agentRouter.post('/plan', async (req, res) => {
  try {
    const userMessage = String(req.body?.message || '').trim();
    if (!userMessage) {
      res.status(400).json({ error: '请输入给 Agent 管家的指令' });
      return;
    }

    const sessionId = req.body?.sessionId ? String(req.body.sessionId) : null;
    const sessionRow = sessionId
      ? (db.prepare('SELECT * FROM agent_sessions WHERE id = ?').get(sessionId) as any)
      : null;
    const session = sessionRow ? mapSessionRow(sessionRow) : null;

    const history: AgentChatTurn[] = Array.isArray(req.body?.history)
      ? req.body.history
      : session
      ? session.messages.map((m) => ({ role: m.role, content: m.content }))
      : [];

    const modelTarget = req.body?.modelTarget === 'main' || session?.modelTarget === 'main' ? 'main' : 'assistant';
    const profileId = String(req.body?.profileId || session?.profileId || 'builtin-general');
    const pinnedCharacterIds: string[] = Array.isArray(req.body?.pinnedCharacterIds)
      ? req.body.pinnedCharacterIds
      : session?.pinnedCharacterIds || [];
    const pinnedLorebookIds: string[] = Array.isArray(req.body?.pinnedLorebookIds)
      ? req.body.pinnedLorebookIds
      : session?.pinnedLorebookIds || [];
    const pinnedPresetIds: string[] = Array.isArray(req.body?.pinnedPresetIds)
      ? req.body.pinnedPresetIds
      : session?.pinnedPresetIds || [];
    const autoExecute = Boolean(req.body?.autoExecute);

    const planned = await planAgentTurn({
      history,
      userMessage,
      modelTarget,
      profileId,
      pinnedCharacterIds,
      pinnedLorebookIds,
      pinnedPresetIds,
    });

    const results = autoExecute && planned.actions.length > 0 ? executeAgentActions(planned.actions) : [];
    const resultMap: Record<string, any> = {};
    for (const r of results) resultMap[r.actionId] = r;

    const now = new Date().toISOString();
    const userMsgObj: AgentSessionMessage = {
      id: `u_${uuidv4().slice(0, 8)}`,
      role: 'user',
      content: userMessage,
      createdAt: now,
    };
    const assistantMsgObj: AgentSessionMessage = {
      id: `a_${uuidv4().slice(0, 8)}`,
      role: 'assistant',
      content: planned.reply,
      actions: planned.actions,
      results: resultMap,
      createdAt: now,
    };

    if (session) {
      const nextMessages = [...session.messages, userMsgObj, assistantMsgObj];
      const nextTitle =
        session.messages.length === 0 && (session.title === '新管家会话' || !session.title.trim())
          ? userMessage.slice(0, 18)
          : session.title;
      db.prepare('UPDATE agent_sessions SET title = ?, messages_json = ?, updated_at = ? WHERE id = ?').run(
        nextTitle,
        JSON.stringify(nextMessages),
        now,
        session.id
      );
    }

    res.json({
      reply: planned.reply,
      actions: planned.actions,
      executed: autoExecute && planned.actions.length > 0,
      results,
      userMessageId: userMsgObj.id,
      assistantMessageId: assistantMsgObj.id,
    });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Agent 规划失败' });
  }
});

agentRouter.post('/execute', (req, res) => {
  const actions: AgentAction[] = Array.isArray(req.body?.actions) ? req.body.actions : [];
  if (actions.length === 0) {
    res.status(400).json({ error: '没有可执行的操作' });
    return;
  }
  const results = executeAgentActions(actions);

  // Persist execution results into session if sessionId & messageId provided
  const sessionId = req.body?.sessionId ? String(req.body.sessionId) : null;
  const messageId = req.body?.messageId ? String(req.body.messageId) : null;
  if (sessionId && messageId) {
    const row = db.prepare('SELECT messages_json FROM agent_sessions WHERE id = ?').get(sessionId) as any;
    if (row) {
      const msgs = safeJson<AgentSessionMessage[]>(row.messages_json, []);
      const updated = msgs.map((m) => {
        if (m.id !== messageId) return m;
        const nextResults = { ...(m.results || {}) };
        for (const r of results) nextResults[r.actionId] = r;
        return { ...m, results: nextResults };
      });
      db.prepare('UPDATE agent_sessions SET messages_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(updated),
        new Date().toISOString(),
        sessionId
      );
    }
  }

  res.json({ ok: true, results });
});
