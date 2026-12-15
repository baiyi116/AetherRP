import { Router } from 'express';
import { db, getModelRouterConfig, getPhase2Config, savePhase2Config } from '../db/database.js';
import {
  assistUserInput,
  generateOrReviseOutline,
  generatePlotNudges,
  getChatDirectorState,
  rollLiveOutlineAfterReply,
  saveChatDirectorState,
  syncWorldClockAfterReply,
} from '../services/directorEngine.js';
import { performWebSearch } from '../services/webSearchEngine.js';
import { completeAssistantTask, resolveEndpoint } from '../services/llmClient.js';
import { mapCharacterRow } from './characters.js';
import { mapPersonaRow } from './personas.js';
import type { ChatMessage } from '../types/models.js';

export const directorRouter = Router();

function loadFullChatMeta(chatId: string) {
  const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId) as any;
  if (!chatRow) throw new Error('对话不存在');
  const charRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(chatRow.character_id);
  if (!charRow) throw new Error('关联角色卡不存在');
  const character = mapCharacterRow(charRow);

  const pRow = chatRow.persona_id
    ? db.prepare('SELECT * FROM personas WHERE id = ?').get(chatRow.persona_id)
    : db.prepare('SELECT * FROM personas ORDER BY is_default DESC, created_at ASC LIMIT 1').get();
  const persona = pRow ? mapPersonaRow(pRow) : null;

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

  return { character, persona, userName: persona?.name || '用户', messages };
}

directorRouter.post('/web-search', async (req, res) => {
  try {
    const query = String(req.body?.query || '').trim();
    if (!query) {
      res.status(400).json({ error: '请输入搜索关键词' });
      return;
    }
    const results = await performWebSearch(query, 5);
    res.json({ query, results });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '联网搜索失败' });
  }
});

directorRouter.post('/:chatId/analyze-preferences', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const p2 = getPhase2Config();
    const endpoint = resolveEndpoint(getModelRouterConfig(), 'assistant');
    const userMsgs = meta.messages
      .filter((m) => m.role === 'user')
      .slice(-12)
      .map((m, i) => `${i + 1}. ${(m.swipes[m.activeSwipe] ?? '').slice(0, 400)}`)
      .join('\n');

    if (!userMsgs.trim()) {
      res.status(400).json({ error: '当前对话用户发言较少，请先聊几轮再分析偏好' });
      return;
    }

    const profile = await completeAssistantTask({
      endpoint,
      systemPrompt:
        '你是玩家偏好分析师。请根据用户的历史回复习惯和现有偏好档案，提炼一份简洁客观的「玩家偏好档案」（150字以内，涵盖：偏好的叙事风格、互动节奏、对话/描写比例、情绪张力偏好及可能雷点）。直接输出精炼要点文本，不要加寒暄。',
      userPrompt: `现有档案：${p2.userPreferences?.profileText || '无'}\n\n用户近期发言样本：\n${userMsgs}`,
      temperature: 0.3,
      maxTokens: 800,
    });

    const nextCfg = {
      ...p2,
      userPreferences: {
        enabled: true,
        profileText: profile.trim(),
      },
    };
    savePhase2Config(nextCfg);
    res.json({ userPreferences: nextCfg.userPreferences });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '用户喜好分析失败' });
  }
});

directorRouter.get('/:chatId', (req, res) => {
  res.json(getChatDirectorState(req.params.chatId));
});

directorRouter.put('/:chatId', (req, res) => {
  const saved = saveChatDirectorState(req.params.chatId, req.body || {});
  res.json(saved);
});

directorRouter.post('/:chatId/generate-outline', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const saved = await generateOrReviseOutline({
      chatId: req.params.chatId,
      character: meta.character,
      userName: meta.userName,
      recentMessages: meta.messages,
      userInstruction: String(req.body?.instruction || ''),
      mode: 'generate',
    });
    res.json(saved);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AI 生成大纲失败' });
  }
});

directorRouter.post('/:chatId/revise-outline', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const saved = await generateOrReviseOutline({
      chatId: req.params.chatId,
      character: meta.character,
      userName: meta.userName,
      recentMessages: meta.messages,
      userInstruction: String(req.body?.instruction || ''),
      mode: 'revise',
    });
    res.json(saved);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AI 修改大纲失败' });
  }
});

directorRouter.post('/:chatId/roll-outline', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const liveOutline = await rollLiveOutlineAfterReply({
      chatId: req.params.chatId,
      characterName: meta.character.name,
      userName: meta.userName,
      recentMessages: meta.messages,
    });
    res.json({ liveOutline });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '滚动更新六维进度失败' });
  }
});

directorRouter.post('/:chatId/generate-nudges', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const options = await generatePlotNudges({
      chatId: req.params.chatId,
      characterName: meta.character.name,
      userName: meta.userName,
      recentMessages: meta.messages,
    });
    res.json({ options });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '生成短期导向失败' });
  }
});

directorRouter.post('/:chatId/assist-input', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const suggestion = await assistUserInput({
      chatId: req.params.chatId,
      characterName: meta.character.name,
      persona: meta.persona,
      recentMessages: meta.messages,
      intent: String(req.body?.intent || ''),
    });
    res.json({ suggestion });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'AI 帮答生成失败' });
  }
});

directorRouter.post('/:chatId/sync-clock', async (req, res) => {
  try {
    const meta = loadFullChatMeta(req.params.chatId);
    const worldClock = await syncWorldClockAfterReply({
      chatId: req.params.chatId,
      characterName: meta.character.name,
      userName: meta.userName,
      recentMessages: meta.messages,
    });
    res.json({ worldClock });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '同步世界时钟失败' });
  }
});
