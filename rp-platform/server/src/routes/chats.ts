import { Router } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { mapCharacterRow, syncEmbeddedCardRegexes } from './characters.js';
import { mapLorebookRow } from './lorebooks.js';
import { mapPersonaRow } from './personas.js';
import { mapPresetRow } from './presets.js';
import { mapRegexRow } from './regex.js';
import { assemblePrompt } from '../services/presetEngine.js';
import { resolveEndpoint, streamChatCompletion } from '../services/llmClient.js';
import { copyMemoryToBranch, extractTurnMemory, restoreEntitiesAfterRollback } from '../services/memoryEngine.js';
import {
  analyzeChatStatuses,
  copyStatusToBranch,
  saveExtractedBlocksForMessage,
} from '../services/statusEngine.js';
import {
  copyDirectorToBranch,
  getChatDirectorState,
  rollLiveOutlineAfterReply,
  runPreTurnJudge,
  saveChatDirectorState,
  syncWorldClockAfterReply,
} from '../services/directorEngine.js';
import {
  applyMvuUpdateBlock,
  copyVariablesToBranch,
  getLatestChatVariables,
  saveChatVariablesSnapshot,
} from '../services/mvuEngine.js';
import { maybeAutoSearchForTurn } from '../services/webSearchEngine.js';
import { getChatBgStatus, setChatBgTaskState } from '../services/bgTaskTracker.js';
import { completeAssistantTask } from '../services/llmClient.js';
import type { ChatMessage, ChatSession, Lorebook, Persona, Preset } from '../types/models.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024 } });
export const chatsRouter = Router();

function mapChatRow(row: any): ChatSession {
  return {
    id: row.id,
    characterId: row.character_id,
    personaId: row.persona_id,
    presetId: row.preset_id,
    title: row.title,
    parentChatId: row.parent_chat_id,
    branchedFromMessageId: row.branched_from_message_id,
    activeLorebookIds: JSON.parse(row.active_lorebook_ids || '[]'),
    transportMode:
      row.transport_mode === 'squash' || row.transport_mode === 'tool_buffer' ? row.transport_mode : 'standard',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMessageRow(row: any): ChatMessage {
  return {
    id: row.id,
    chatId: row.chat_id,
    role: row.role,
    swipes: JSON.parse(row.swipes || '[]'),
    activeSwipe: Number(row.active_swipe || 0),
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function loadChatContext(chatId: string) {
  const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
  if (!chatRow) throw new Error('对话不存在');
  const chat = mapChatRow(chatRow);

  const charRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(chat.characterId);
  if (!charRow) throw new Error('关联角色卡不存在');
  const character = mapCharacterRow(charRow);

  let persona: Persona | null = null;
  if (chat.personaId) {
    const pRow = db.prepare('SELECT * FROM personas WHERE id = ?').get(chat.personaId);
    if (pRow) persona = mapPersonaRow(pRow);
  }
  if (!persona) {
    const defaultP = db.prepare('SELECT * FROM personas ORDER BY is_default DESC, created_at ASC LIMIT 1').get();
    if (defaultP) persona = mapPersonaRow(defaultP);
  }

  let presetRow = chat.presetId ? db.prepare('SELECT * FROM presets WHERE id = ?').get(chat.presetId) : null;
  if (!presetRow) {
    presetRow = db.prepare('SELECT * FROM presets ORDER BY is_active DESC, updated_at DESC LIMIT 1').get();
  }
  if (!presetRow) throw new Error('未找到可用预设');
  const preset: Preset = mapPresetRow(presetRow);

  // Gather active lorebooks: global + character linked + persona linked + chat active
  const allLbRows = db.prepare('SELECT * FROM lorebooks').all().map(mapLorebookRow);
  const charLbSet = new Set(character.linkedLorebookIds || []);
  const personaLbSet = new Set(persona?.linkedLorebookIds || []);
  const chatLbSet = new Set(chat.activeLorebookIds);
  const lorebooks: Lorebook[] = allLbRows.filter(
    (lb) => lb.enabledGlobal || charLbSet.has(lb.id) || personaLbSet.has(lb.id) || chatLbSet.has(lb.id)
  );

  const allRegex = db.prepare('SELECT * FROM regex_rules').all().map(mapRegexRow);
  const regexRules = allRegex.filter(
    (r) =>
      r.scope === 'global' ||
      (r.scope === 'preset' && r.targetId === preset.id) ||
      (r.scope === 'character' && r.targetId === character.id)
  );
  const messages = db
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
    .all(chatId)
    .map(mapMessageRow);

  return { chat, character, persona, preset, lorebooks, regexRules, messages };
}

chatsRouter.get('/', (req, res) => {
  const characterId = req.query.characterId as string | undefined;
  const rows = characterId
    ? db.prepare('SELECT * FROM chats WHERE character_id = ? ORDER BY updated_at DESC').all(characterId)
    : db.prepare('SELECT * FROM chats ORDER BY updated_at DESC').all();
  res.json(rows.map(mapChatRow));
});

chatsRouter.post('/', (req, res) => {
  const { characterId, personaId, presetId, title, greetingIndex } = req.body || {};
  const charRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(characterId) as any;
  if (!charRow) {
    res.status(404).json({ error: '角色卡不存在' });
    return;
  }
  const existingRegCount = (
    db.prepare("SELECT COUNT(*) as c FROM regex_rules WHERE scope = 'character' AND target_id = ?").get(charRow.id) as { c: number }
  ).c;
  if (existingRegCount === 0 && charRow.raw_card_json) {
    syncEmbeddedCardRegexes(charRow.id, charRow.raw_card_json);
  }
  const character = mapCharacterRow(charRow);
  const id = uuidv4();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO chats (id, character_id, persona_id, preset_id, title, parent_chat_id, branched_from_message_id, active_lorebook_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)'
  ).run(
    id,
    character.id,
    personaId || null,
    presetId || null,
    title || `${character.name} 的新对话`,
    JSON.stringify(character.linkedLorebookId ? [character.linkedLorebookId] : []),
    now,
    now
  );

  // Seed opening greeting with all alternate greetings as swipes!
  const allGreetings = [character.firstMes, ...character.alternateGreetings].filter((g) => g && g.trim());
  if (allGreetings.length > 0) {
    const activeIdx =
      typeof greetingIndex === 'number' && greetingIndex >= 0 && greetingIndex < allGreetings.length
        ? greetingIndex
        : 0;
    db.prepare(
      'INSERT INTO messages (id, chat_id, role, swipes, active_swipe, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)'
    ).run(uuidv4(), id, 'assistant', JSON.stringify(allGreetings), activeIdx, now, now);
  }

  const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(id);
  const messages = db
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
    .all(id)
    .map(mapMessageRow);
  res.status(201).json({ chat: mapChatRow(chatRow), messages });
});

chatsRouter.get('/:id', (req, res) => {
  try {
    const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(req.params.id);
    if (!chatRow) {
      res.status(404).json({ error: '对话不存在' });
      return;
    }
    const messages = db
      .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
      .all(req.params.id)
      .map(mapMessageRow);
    res.json({ chat: mapChatRow(chatRow), messages });
  } catch (err: any) {
    res.status(500).json({ error: err?.message });
  }
});

chatsRouter.put('/:id', (req, res) => {
  const existing = db.prepare('SELECT * FROM chats WHERE id = ?').get(req.params.id) as any;
  if (!existing) {
    res.status(404).json({ error: '对话不存在' });
    return;
  }
  const b = req.body || {};
  const now = new Date().toISOString();
  const nextTransportMode =
    b.transportMode === 'standard' || b.transportMode === 'squash' || b.transportMode === 'tool_buffer'
      ? b.transportMode
      : existing.transport_mode || 'standard';
  db.prepare(
    'UPDATE chats SET title = ?, persona_id = ?, preset_id = ?, active_lorebook_ids = ?, transport_mode = ?, updated_at = ? WHERE id = ?'
  ).run(
    b.title ?? existing.title,
    b.personaId !== undefined ? b.personaId : existing.persona_id,
    b.presetId !== undefined ? b.presetId : existing.preset_id,
    b.activeLorebookIds ? JSON.stringify(b.activeLorebookIds) : existing.active_lorebook_ids,
    nextTransportMode,
    now,
    req.params.id
  );
  const updated = db.prepare('SELECT * FROM chats WHERE id = ?').get(req.params.id);
  res.json(mapChatRow(updated));
});

chatsRouter.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM chats WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

function tryResolveCuratorEndpoint() {
  try {
    return resolveEndpoint(getModelRouterConfig(), 'lorebookCurator');
  } catch {
    return null;
  }
}

// Prompt Inspector: see exact assembled prompt with Static Cache vs History vs Dynamic Tail
chatsRouter.post('/:id/inspect-prompt', async (req, res) => {
  try {
    const ctx = loadChatContext(req.params.id);
    const routerCfg = getModelRouterConfig();
    const phase2Config = getPhase2Config();
    const endpoint = routerCfg.endpoints.find((e) => e.id === routerCfg.mainEndpointId) || routerCfg.endpoints[0];
    const draftUserMessage = req.body?.draftUserMessage as string | undefined;
    const runAiCurator = Boolean(req.body?.runAiCurator);

    const messages = [...ctx.messages];
    if (draftUserMessage && draftUserMessage.trim()) {
      const now = new Date().toISOString();
      messages.push({
        id: 'draft',
        chatId: ctx.chat.id,
        role: 'user',
        swipes: [draftUserMessage.trim()],
        activeSwipe: 0,
        sortOrder: messages.length,
        createdAt: now,
        updatedAt: now,
      });
    }

    const assembled = await assemblePrompt({
      chatId: ctx.chat.id,
      character: ctx.character,
      persona: ctx.persona,
      preset: ctx.preset,
      lorebooks: ctx.lorebooks,
      messages,
      regexRules: ctx.regexRules,
      contextLimit: endpoint?.contextLimit || 128000,
      phase2Config,
      curatorEndpoint: runAiCurator ? tryResolveCuratorEndpoint() : null,
      skipAiCurator: !runAiCurator,
    });

    res.json(assembled);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '提示词透视失败' });
  }
});

// Send user message + stream assistant reply (SSE)
chatsRouter.post('/:id/send', async (req, res) => {
  const { content } = req.body || {};
  const chatId = req.params.id;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const sendEvent = (event: string, data: any) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  try {
    const ctx = loadChatContext(chatId);
    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'main');
    const now = new Date().toISOString();

    let nextOrder = ctx.messages.length > 0 ? ctx.messages[ctx.messages.length - 1].sortOrder + 1 : 0;
    const messagesForPrompt = [...ctx.messages];

    if (typeof content === 'string' && content.trim()) {
      const userMsgId = uuidv4();
      const userMsg: ChatMessage = {
        id: userMsgId,
        chatId,
        role: 'user',
        swipes: [content.trim()],
        activeSwipe: 0,
        sortOrder: nextOrder++,
        createdAt: now,
        updatedAt: now,
      };
      db.prepare(
        'INSERT INTO messages (id, chat_id, role, swipes, active_swipe, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)'
      ).run(userMsgId, chatId, 'user', JSON.stringify(userMsg.swipes), userMsg.sortOrder, now, now);
      messagesForPrompt.push(userMsg);
      sendEvent('user_message', userMsg);
    }

    const phase2Config = getPhase2Config();
    let preTurnJudgeNote = '';
    if (phase2Config.thinking?.mode === 'pre_turn_judge') {
      try {
        preTurnJudgeNote = await runPreTurnJudge({
          chatId,
          characterName: ctx.character.name,
          userName: ctx.persona?.name || 'User',
          recentMessages: messagesForPrompt,
          phase2Config,
        });
      } catch (e: any) {
        console.warn('[AetherRP Judge] Pre-turn judge skipped:', e?.message);
      }
    }

    // Optional Auto Web Search ("狐搜") before reply
    const recentTextForSearch = messagesForPrompt
      .slice(-3)
      .map((m) => m.swipes[m.activeSwipe] ?? '')
      .join('\n');
    const webSearchContext = await maybeAutoSearchForTurn(recentTextForSearch);

    const assembled = await assemblePrompt({
      chatId: ctx.chat.id,
      character: ctx.character,
      persona: ctx.persona,
      preset: ctx.preset,
      lorebooks: ctx.lorebooks,
      messages: messagesForPrompt,
      regexRules: ctx.regexRules,
      contextLimit: endpoint.contextLimit,
      phase2Config,
      curatorEndpoint: tryResolveCuratorEndpoint(),
      preTurnJudgeNote,
      webSearchContext,
    });

    sendEvent('prompt_meta', {
      totalEstimatedTokens: assembled.totalEstimatedTokens,
      staticTokens: assembled.staticTokens,
      historyTokens: assembled.historyTokens,
      dynamicTokens: assembled.dynamicTokens,
      triggeredLorebookEntries: assembled.triggeredLorebookEntries,
      curatorDroppedEntries: assembled.curatorDroppedEntries,
      curatorNote: assembled.curatorNote,
    });

    const assistantMsgId = uuidv4();
    const assistantOrder = nextOrder;
    sendEvent('assistant_start', { id: assistantMsgId, sortOrder: assistantOrder });

    const suppressNative =
      phase2Config.thinking?.mode !== 'native' && Boolean(phase2Config.thinking?.suppressNativeInCustomMode);

    const fullReply = await streamChatCompletion({
      endpoint,
      messages: assembled.messages,
      temperature: ctx.preset.temperature,
      topP: ctx.preset.topP,
      maxTokens: ctx.preset.maxTokens,
      retries: phase2Config.lorebook.autoRetryCount,
      transportMode: ctx.chat.transportMode || 'standard',
      thinkingControl: {
        suppressNative,
        customSuppressBodyJson: phase2Config.thinking?.customSuppressBodyJson,
        nativeEffort: phase2Config.thinking?.nativeEffort,
      },
      signal: abortController.signal,
      onChunk: (delta) => sendEvent('chunk', { delta }),
    });

    const doneAt = new Date().toISOString();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      chatId,
      role: 'assistant',
      swipes: [fullReply],
      activeSwipe: 0,
      sortOrder: assistantOrder,
      createdAt: doneAt,
      updatedAt: doneAt,
    };

    db.prepare(
      'INSERT INTO messages (id, chat_id, role, swipes, active_swipe, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)'
    ).run(assistantMsgId, chatId, 'assistant', JSON.stringify(assistantMsg.swipes), assistantOrder, doneAt, doneAt);
    db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(doneAt, chatId);

    sendEvent('done', assistantMsg);
    res.end();

    // Clear one-shot temp directive & pending nudge after consumption
    const dirState = getChatDirectorState(chatId);
    if ((dirState.tempDirective && dirState.tempDirectiveOnce) || dirState.pendingNudge) {
      saveChatDirectorState(chatId, {
        tempDirective: dirState.tempDirectiveOnce ? '' : dirState.tempDirective,
        pendingNudge: '',
      });
    }

    // Async background World Clock & Scene Sync (non-blocking!)
    if (phase2Config.director?.enabled && phase2Config.director.autoUpdateClockAfterReply) {
      setChatBgTaskState(chatId, 'clock', 'running');
      syncWorldClockAfterReply({
        chatId,
        characterName: ctx.character.name,
        userName: ctx.persona?.name || 'User',
        recentMessages: [...messagesForPrompt, assistantMsg],
      })
        .then(() => setChatBgTaskState(chatId, 'clock', 'ok'))
        .catch((err) => {
          setChatBgTaskState(chatId, 'clock', 'error', err?.message || '同步失败');
          console.warn('[AetherRP Director] Background clock sync skipped:', err?.message);
        });
    }

    // Async background 6D Live Outline rolling update (狐构 style, non-blocking!)
    if (phase2Config.director?.enabled && phase2Config.director.autoUpdateOutlineAfterReply) {
      setChatBgTaskState(chatId, 'outline', 'running');
      rollLiveOutlineAfterReply({
        chatId,
        characterName: ctx.character.name,
        userName: ctx.persona?.name || 'User',
        recentMessages: [...messagesForPrompt, assistantMsg],
      })
        .then(() => setChatBgTaskState(chatId, 'outline', 'ok'))
        .catch((err) => {
          setChatBgTaskState(chatId, 'outline', 'error', err?.message || '更新失败');
          console.warn('[AetherRP Outline] Background 6D outline roll skipped:', err?.message);
        });
    }

    // Apply native MVU <UpdateVariable> commands (bound to assistantMsgId for rollback safety!)
    const curVars = getLatestChatVariables(chatId);
    const mvuRes = applyMvuUpdateBlock(curVars, fullReply);
    if (mvuRes.changed) {
      saveChatVariablesSnapshot(chatId, assistantMsgId, assistantOrder, mvuRes.nextStatData);
    }

    // Auto-extract inline status blocks with author beautification regexes (sync & fast, bound to message_id)
    if (phase2Config.status?.enabled) {
      saveExtractedBlocksForMessage(chatId, assistantMsgId, assistantOrder, fullReply, ctx.regexRules);
    }

    // Async background Dual-Track Memory Extraction (non-blocking!)
    if (phase2Config.memory?.enabled && phase2Config.memory.autoExtractAfterReply) {
      setChatBgTaskState(chatId, 'memory', 'running');
      extractTurnMemory({
        chatId,
        characterName: ctx.character.name,
        userName: ctx.persona?.name || 'User',
        recentMessages: [...messagesForPrompt, assistantMsg],
        targetAssistantMessage: assistantMsg,
      })
        .then(() => setChatBgTaskState(chatId, 'memory', 'ok'))
        .catch((err) => {
          setChatBgTaskState(chatId, 'memory', 'error', err?.message || '提炼失败');
          console.warn('[AetherRP Memory] Background extraction skipped:', err?.message);
        });
    }

    // Async background Independent Status Analysis (non-blocking!)
    if (phase2Config.status?.enabled && phase2Config.status.autoAnalyzeAfterReply) {
      setChatBgTaskState(chatId, 'status', 'running');
      analyzeChatStatuses({
        chatId,
        characterName: ctx.character.name,
        userName: ctx.persona?.name || 'User',
        recentMessages: [...messagesForPrompt, assistantMsg],
        targetAssistantMessage: assistantMsg,
      })
        .then(() => setChatBgTaskState(chatId, 'status', 'ok'))
        .catch((err) => {
          setChatBgTaskState(chatId, 'status', 'error', err?.message || '分析失败');
          console.warn('[AetherRP Status] Background analysis skipped:', err?.message);
        });
    }
  } catch (err: any) {
    if (!abortController.signal.aborted) {
      sendEvent('error', { message: err?.message || '生成失败' });
    }
    res.end();
  }
});

// Swipe regenerate on an existing assistant message (adds a new swipe and streams it)
chatsRouter.post('/:id/messages/:msgId/swipe-regenerate', async (req, res) => {
  const { id: chatId, msgId } = req.params;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const sendEvent = (event: string, data: any) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  try {
    const ctx = loadChatContext(chatId);
    const targetIdx = ctx.messages.findIndex((m) => m.id === msgId);
    if (targetIdx === -1) throw new Error('目标消息不存在');
    const targetMsg = ctx.messages[targetIdx];

    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'main');

    const messagesBefore = ctx.messages.slice(0, targetIdx);
    const phase2Config = getPhase2Config();
    const assembled = await assemblePrompt({
      chatId: ctx.chat.id,
      character: ctx.character,
      persona: ctx.persona,
      preset: ctx.preset,
      lorebooks: ctx.lorebooks,
      messages: messagesBefore,
      regexRules: ctx.regexRules,
      contextLimit: endpoint.contextLimit,
      phase2Config,
      curatorEndpoint: tryResolveCuratorEndpoint(),
    });

    const suppressNative =
      phase2Config.thinking?.mode !== 'native' && Boolean(phase2Config.thinking?.suppressNativeInCustomMode);

    const fullReply = await streamChatCompletion({
      endpoint,
      messages: assembled.messages,
      temperature: ctx.preset.temperature,
      topP: ctx.preset.topP,
      maxTokens: ctx.preset.maxTokens,
      retries: phase2Config.lorebook.autoRetryCount,
      transportMode: ctx.chat.transportMode || 'standard',
      thinkingControl: {
        suppressNative,
        customSuppressBodyJson: phase2Config.thinking?.customSuppressBodyJson,
        nativeEffort: phase2Config.thinking?.nativeEffort,
      },
      signal: abortController.signal,
      onChunk: (delta) => sendEvent('chunk', { delta }),
    });

    const updatedSwipes = [...targetMsg.swipes, fullReply];
    const newActiveSwipe = updatedSwipes.length - 1;
    const now = new Date().toISOString();

    db.prepare('UPDATE messages SET swipes = ?, active_swipe = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(updatedSwipes),
      newActiveSwipe,
      now,
      msgId
    );
    db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, chatId);

    const updatedRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(msgId);
    sendEvent('done', mapMessageRow(updatedRow));
    res.end();
  } catch (err: any) {
    if (!abortController.signal.aborted) {
      sendEvent('error', { message: err?.message || '重生成失败' });
    }
    res.end();
  }
});

// Edit message content or switch active swipe
chatsRouter.put('/:id/messages/:msgId', (req, res) => {
  const row = db.prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?').get(req.params.msgId, req.params.id);
  if (!row) {
    res.status(404).json({ error: '消息不存在' });
    return;
  }
  const msg = mapMessageRow(row);
  const { content, activeSwipe } = req.body || {};
  const swipes = [...msg.swipes];
  let nextActive = msg.activeSwipe;

  if (typeof activeSwipe === 'number' && activeSwipe >= 0 && activeSwipe < swipes.length) {
    nextActive = activeSwipe;
  }
  if (typeof content === 'string') {
    swipes[nextActive] = content;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE messages SET swipes = ?, active_swipe = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(swipes),
    nextActive,
    now,
    msg.id
  );
  db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, req.params.id);

  const updated = db.prepare('SELECT * FROM messages WHERE id = ?').get(msg.id);
  res.json(mapMessageRow(updated));
});

// Delete message (optionally truncate all following messages)
chatsRouter.delete('/:id/messages/:msgId', (req, res) => {
  const truncateAfter = req.query.truncateAfter === 'true';
  const row = db.prepare('SELECT * FROM messages WHERE id = ? AND chat_id = ?').get(req.params.msgId, req.params.id) as any;
  if (!row) {
    res.status(404).json({ error: '消息不存在' });
    return;
  }
  if (truncateAfter) {
    db.prepare('DELETE FROM messages WHERE chat_id = ? AND sort_order >= ?').run(req.params.id, row.sort_order);
  } else {
    db.prepare('DELETE FROM messages WHERE id = ?').run(req.params.msgId);
  }
  restoreEntitiesAfterRollback(req.params.id);
  res.json({ ok: true });
});

// Branch chat from a specific message
chatsRouter.post('/:id/branch', (req, res) => {
  const { fromMessageId, title } = req.body || {};
  const parentRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(req.params.id);
  if (!parentRow) {
    res.status(404).json({ error: '原对话不存在' });
    return;
  }
  const parent = mapChatRow(parentRow);
  const allMsgs = db
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
    .all(parent.id)
    .map(mapMessageRow);

  const cutIdx = fromMessageId ? allMsgs.findIndex((m) => m.id === fromMessageId) : allMsgs.length - 1;
  const copiedMsgs = cutIdx >= 0 ? allMsgs.slice(0, cutIdx + 1) : allMsgs;

  const newChatId = uuidv4();
  const now = new Date().toISOString();

  db.prepare(
    'INSERT INTO chats (id, character_id, persona_id, preset_id, title, parent_chat_id, branched_from_message_id, active_lorebook_ids, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    newChatId,
    parent.characterId,
    parent.personaId,
    parent.presetId,
    title || `${parent.title} (分支)`,
    parent.id,
    fromMessageId || null,
    JSON.stringify(parent.activeLorebookIds),
    now,
    now
  );

  const messageIdMap = new Map<string, string>();
  for (let i = 0; i < copiedMsgs.length; i++) {
    const m = copiedMsgs[i];
    const newMsgId = uuidv4();
    messageIdMap.set(m.id, newMsgId);
    db.prepare(
      'INSERT INTO messages (id, chat_id, role, swipes, active_swipe, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(newMsgId, newChatId, m.role, JSON.stringify(m.swipes), m.activeSwipe, i, m.createdAt, now);
  }

  const cutSortOrder = copiedMsgs.length > 0 ? copiedMsgs[copiedMsgs.length - 1].sortOrder : -1;
  copyMemoryToBranch(parent.id, newChatId, cutSortOrder, messageIdMap);
  copyStatusToBranch(parent.id, newChatId, cutSortOrder, messageIdMap);
  copyDirectorToBranch(parent.id, newChatId);
  copyVariablesToBranch(parent.id, newChatId, cutSortOrder, messageIdMap);

  const newChatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(newChatId);
  const newMsgs = db
    .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
    .all(newChatId)
    .map(mapMessageRow);

  res.status(201).json({ chat: mapChatRow(newChatRow), messages: newMsgs });
});

// Continue generating on the last assistant message (appends streamed text)
chatsRouter.post('/:id/continue', async (req, res) => {
  const chatId = req.params.id;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();

  const sendEvent = (event: string, data: any) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abortController.abort();
  });

  try {
    const ctx = loadChatContext(chatId);
    const lastMsg = ctx.messages[ctx.messages.length - 1];
    if (!lastMsg || lastMsg.role !== 'assistant') {
      throw new Error('最后一条消息不是角色回复，无法继续生成');
    }

    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, 'main');

    const phase2Config = getPhase2Config();
    const assembled = await assemblePrompt({
      chatId: ctx.chat.id,
      character: ctx.character,
      persona: ctx.persona,
      preset: ctx.preset,
      lorebooks: ctx.lorebooks,
      messages: ctx.messages,
      regexRules: ctx.regexRules,
      contextLimit: endpoint.contextLimit,
      phase2Config,
      curatorEndpoint: null,
      skipAiCurator: true,
    });

    // Append subtle continue nudge in dynamic tail
    assembled.messages.push({
      role: 'system',
      content: '请紧接上一条角色回复的末尾自然续写后续内容，不要重复已经写过的句子。',
      source: '继续生成指令',
      zone: 'dynamic_tail',
      estimatedTokens: 30,
    });

    const addition = await streamChatCompletion({
      endpoint,
      messages: assembled.messages,
      temperature: ctx.preset.temperature,
      topP: ctx.preset.topP,
      maxTokens: ctx.preset.maxTokens,
      retries: phase2Config.lorebook.autoRetryCount,
      transportMode: ctx.chat.transportMode || 'standard',
      signal: abortController.signal,
      onChunk: (delta) => sendEvent('chunk', { delta }),
    });

    const swipes = [...lastMsg.swipes];
    swipes[lastMsg.activeSwipe] = (swipes[lastMsg.activeSwipe] || '') + addition;
    const now = new Date().toISOString();

    db.prepare('UPDATE messages SET swipes = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(swipes),
      now,
      lastMsg.id
    );
    db.prepare('UPDATE chats SET updated_at = ? WHERE id = ?').run(now, chatId);

    const updatedRow = db.prepare('SELECT * FROM messages WHERE id = ?').get(lastMsg.id);
    sendEvent('done', mapMessageRow(updatedRow));
    res.end();
  } catch (err: any) {
    if (!abortController.signal.aborted) {
      sendEvent('error', { message: err?.message || '继续生成失败' });
    }
    res.end();
  }
});

// Import SillyTavern .jsonl chat log into a character
chatsRouter.post('/import-jsonl', upload.single('file'), (req, res) => {
  try {
    const characterId = req.body?.characterId;
    if (!characterId || !req.file) {
      res.status(400).json({ error: '请指定角色卡并上传 .jsonl 聊天记录文件' });
      return;
    }
    const charRow = db.prepare('SELECT * FROM characters WHERE id = ?').get(characterId);
    if (!charRow) {
      res.status(404).json({ error: '角色卡不存在' });
      return;
    }
    const character = mapCharacterRow(charRow);
    const lines = req.file.buffer
      .toString('utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const parsedMsgs: Array<{ role: 'user' | 'assistant' | 'system'; swipes: string[]; activeSwipe: number }> = [];
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        // Skip ST metadata header line (has chat_metadata or user_name without mes)
        if (typeof obj.mes !== 'string' && !Array.isArray(obj.swipes)) continue;
        const role: 'user' | 'assistant' | 'system' = obj.is_system
          ? 'system'
          : obj.is_user
          ? 'user'
          : 'assistant';
        const swipes =
          Array.isArray(obj.swipes) && obj.swipes.length > 0
            ? obj.swipes.map(String)
            : [String(obj.mes || '')];
        const activeSwipe =
          typeof obj.swipe_id === 'number' && obj.swipe_id >= 0 && obj.swipe_id < swipes.length
            ? obj.swipe_id
            : 0;
        parsedMsgs.push({ role, swipes, activeSwipe });
      } catch {
        // skip invalid line
      }
    }

    const chatId = uuidv4();
    const now = new Date().toISOString();
    const title = req.file.originalname.replace(/\.jsonl$/i, '') || `${character.name} (导入存档)`;

    db.prepare(
      'INSERT INTO chats (id, character_id, persona_id, preset_id, title, parent_chat_id, branched_from_message_id, active_lorebook_ids, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, NULL, NULL, ?, ?, ?)'
    ).run(chatId, character.id, title, JSON.stringify(character.linkedLorebookIds || []), now, now);

    for (let i = 0; i < parsedMsgs.length; i++) {
      const m = parsedMsgs[i];
      db.prepare(
        'INSERT INTO messages (id, chat_id, role, swipes, active_swipe, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(uuidv4(), chatId, m.role, JSON.stringify(m.swipes), m.activeSwipe, i, now, now);
    }

    const chatRow = db.prepare('SELECT * FROM chats WHERE id = ?').get(chatId);
    const messages = db
      .prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY sort_order ASC')
      .all(chatId)
      .map(mapMessageRow);
    res.status(201).json({ chat: mapChatRow(chatRow), messages });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '导入 .jsonl 失败' });
  }
});

// Export chat as SillyTavern compatible .jsonl
chatsRouter.get('/:id/export-jsonl', (req, res) => {
  try {
    const ctx = loadChatContext(req.params.id);
    const userName = ctx.persona?.name || 'User';
    const header = JSON.stringify({
      user_name: userName,
      character_name: ctx.character.name,
      create_date: ctx.chat.createdAt,
      chat_metadata: {},
    });

    const msgLines = ctx.messages.map((m) =>
      JSON.stringify({
        name: m.role === 'user' ? userName : ctx.character.name,
        is_user: m.role === 'user',
        is_system: m.role === 'system',
        send_date: m.createdAt,
        mes: m.swipes[m.activeSwipe] ?? '',
        swipes: m.swipes,
        swipe_id: m.activeSwipe,
      })
    );

    const content = [header, ...msgLines].join('\n');
    const safeName = encodeURIComponent(`${ctx.character.name}_${ctx.chat.title}.jsonl`);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${safeName}`);
    res.send(content);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '导出失败' });
  }
});

chatsRouter.get('/:id/bg-status', (req, res) => {
  res.json(getChatBgStatus(req.params.id));
});

chatsRouter.get('/:id/variables', (req, res) => {
  res.json({ statData: getLatestChatVariables(req.params.id) });
});

// Persist variables written back from interactive TavernHelper cards / MVU UIs (e.g. 主播模拟器创角)
chatsRouter.put('/:id/variables', (req, res) => {
  const chatId = req.params.id;
  const incoming = req.body?.statData;
  if (!incoming || typeof incoming !== 'object') {
    res.status(400).json({ error: '缺少有效的 statData 变量对象' });
    return;
  }
  const lastMsg = db
    .prepare('SELECT id, sort_order FROM messages WHERE chat_id = ? ORDER BY sort_order DESC LIMIT 1')
    .get(chatId) as { id: string; sort_order: number } | undefined;

  saveChatVariablesSnapshot(
    chatId,
    lastMsg?.id || null,
    lastMsg ? Number(lastMsg.sort_order) : 0,
    incoming
  );
  res.json({ ok: true, statData: incoming });
});

// ==================== TIER 3 TAVERNHELPER BRIDGE (WORLDBOOK + GENERATE) ====================
function findLorebookByNameOrChat(chatId: string, name?: string): any | null {
  if (name && name.trim()) {
    const exact = db.prepare('SELECT * FROM lorebooks WHERE name = ? LIMIT 1').get(name.trim());
    if (exact) return exact;
    const like = db.prepare('SELECT * FROM lorebooks WHERE name LIKE ? LIMIT 1').get(`%${name.trim()}%`);
    if (like) return like;
  }
  // Fallback to chat's character primary lorebook
  const chat = db.prepare('SELECT character_id, active_lorebook_ids FROM chats WHERE id = ?').get(chatId) as any;
  if (!chat) return null;
  const char = db.prepare('SELECT linked_lorebook_id FROM characters WHERE id = ?').get(chat.character_id) as any;
  if (char?.linked_lorebook_id) {
    return db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(char.linked_lorebook_id) || null;
  }
  return null;
}

function toTavernWorldbookEntries(entries: any[]): any[] {
  return (entries || []).map((e: any, idx: number) => ({
    uid: e.uid ?? idx,
    name: e.comment || e.title || `条目 ${idx + 1}`,
    content: String(e.content || ''),
    enabled: e.enabled !== false,
    strategy: {
      type: e.constant ? 'constant' : 'selective',
      keys: Array.isArray(e.keys) ? e.keys : [],
      keys_secondary: { logic: 'and_any', keys: Array.isArray(e.secondaryKeys) ? e.secondaryKeys : [] },
      scan_depth: 'same_as_global',
    },
    position: {
      type: e.position === 'after_char' ? 'after_character_definition' : 'before_character_definition',
      role: 'system',
      depth: Number(e.depth ?? 4),
      order: Number(e.order ?? idx * 10),
    },
    recursion: {
      prevent_incoming: false,
      prevent_outgoing: false,
      delay_until: null,
    },
    extra: {},
  }));
}

function fromTavernWorldbookEntries(thEntries: any[]): any[] {
  return (thEntries || []).map((e: any, idx: number) => {
    const keys = Array.isArray(e.strategy?.keys)
      ? e.strategy.keys.map(String)
      : Array.isArray(e.keys)
      ? e.keys.map(String)
      : [];
    const secondaryKeys = Array.isArray(e.strategy?.keys_secondary?.keys)
      ? e.strategy.keys_secondary.keys.map(String)
      : [];
    const isConstant = e.strategy?.type === 'constant' || Boolean(e.constant);
    return {
      uid: String(e.uid ?? uuidv4()),
      title: String(e.name || e.comment || `条目 ${idx + 1}`),
      comment: String(e.name || e.comment || `条目 ${idx + 1}`),
      keys,
      secondaryKeys,
      content: String(e.content || ''),
      enabled: e.enabled !== false,
      constant: isConstant,
      selective: !isConstant,
      order: Number(e.position?.order ?? e.order ?? idx * 10),
      position:
        e.position?.type === 'after_character_definition' || e.position === 'after_char'
          ? 'after_char'
          : 'before_char',
      depth: Number(e.position?.depth ?? e.depth ?? 4),
      caseSensitive: false,
    };
  });
}

chatsRouter.get('/:id/th-worldbooks', (req, res) => {
  const chat = db.prepare('SELECT id, title, character_id, active_lorebook_ids FROM chats WHERE id = ?').get(req.params.id) as any;
  if (!chat) {
    res.status(404).json({ error: '对话不存在' });
    return;
  }
  const char = db.prepare('SELECT linked_lorebook_id, linked_lorebook_ids FROM characters WHERE id = ?').get(chat.character_id) as any;
  const charIds: string[] = Array.from(
    new Set([
      ...(char?.linked_lorebook_id ? [char.linked_lorebook_id] : []),
      ...JSON.parse(char?.linked_lorebook_ids || '[]'),
    ])
  );
  const chatIds: string[] = JSON.parse(chat.active_lorebook_ids || '[]');
  const allLbs = db.prepare('SELECT id, name FROM lorebooks').all() as Array<{ id: string; name: string }>;
  const nameById = new Map(allLbs.map((l) => [l.id, l.name]));

  const primary = charIds[0] ? nameById.get(charIds[0]) || null : null;
  const additional = charIds.slice(1).map((id) => nameById.get(id)).filter((x): x is string => Boolean(x));
  const chatBookId = chatIds.find((id) => (nameById.get(id) || '').includes('对话专属')) || chatIds[0] || null;
  const chatBookName = chatBookId ? nameById.get(chatBookId) || null : null;

  res.json({
    primary,
    additional,
    chatBookName,
    allNames: allLbs.map((l) => l.name),
  });
});

chatsRouter.post('/:id/th-worldbooks/chat-book', (req, res) => {
  const chat = db.prepare('SELECT id, title, active_lorebook_ids FROM chats WHERE id = ?').get(req.params.id) as any;
  if (!chat) {
    res.status(404).json({ error: '对话不存在' });
    return;
  }
  const activeIds: string[] = JSON.parse(chat.active_lorebook_ids || '[]');
  const requestedName = String(req.body?.name || '').trim();
  const bookName = requestedName || `【对话专属】${chat.title} 衍生设定集`;

  // Reuse if already bound to this chat or exists by exact name
  let existing = db.prepare('SELECT id, name FROM lorebooks WHERE name = ?').get(bookName) as
    | { id: string; name: string }
    | undefined;
  if (!existing && activeIds.length > 0) {
    for (const id of activeIds) {
      const r = db.prepare('SELECT id, name FROM lorebooks WHERE id = ?').get(id) as
        | { id: string; name: string }
        | undefined;
      if (r && r.name.includes('对话专属')) {
        existing = r;
        break;
      }
    }
  }

  const now = new Date().toISOString();
  if (!existing) {
    const newId = uuidv4();
    db.prepare(
      'INSERT INTO lorebooks (id, name, description, enabled_global, tags, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
    ).run(newId, bookName, `仅绑定于对话「${chat.title}」的专属世界书 (Chatbook)`, '["对话专属"]', '[]', now, now);
    existing = { id: newId, name: bookName };
  }

  if (!activeIds.includes(existing.id)) {
    const nextIds = [...activeIds, existing.id];
    db.prepare('UPDATE chats SET active_lorebook_ids = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(nextIds),
      now,
      chat.id
    );
  }

  res.json({ ok: true, id: existing.id, name: existing.name });
});

chatsRouter.get('/:id/th-worldbooks/entries', (req, res) => {
  const name = req.query.name ? String(req.query.name) : undefined;
  const lb = findLorebookByNameOrChat(req.params.id, name);
  if (!lb) {
    res.json({ name: name || '', entries: [] });
    return;
  }
  const entries = JSON.parse(lb.entries || '[]');
  res.json({ id: lb.id, name: lb.name, entries: toTavernWorldbookEntries(entries) });
});

chatsRouter.put('/:id/th-worldbooks/entries', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const thEntries = Array.isArray(req.body?.entries) ? req.body.entries : [];
  let lb = findLorebookByNameOrChat(req.params.id, name);
  const now = new Date().toISOString();
  const converted = fromTavernWorldbookEntries(thEntries);

  if (!lb) {
    // Auto-create chat-scoped lorebook if card writes to a brand-new book name
    const newId = uuidv4();
    const bookName = name || `【对话专属】${req.params.id.slice(0, 8)} 设定集`;
    db.prepare(
      'INSERT INTO lorebooks (id, name, description, enabled_global, tags, entries, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)'
    ).run(newId, bookName, '由角色卡交互界面自动创建的专属世界书', '["对话专属"]', JSON.stringify(converted), now, now);
    const chat = db.prepare('SELECT active_lorebook_ids FROM chats WHERE id = ?').get(req.params.id) as any;
    if (chat) {
      const ids: string[] = JSON.parse(chat.active_lorebook_ids || '[]');
      if (!ids.includes(newId)) {
        db.prepare('UPDATE chats SET active_lorebook_ids = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify([...ids, newId]),
          now,
          req.params.id
        );
      }
    }
    res.json({ ok: true, id: newId, name: bookName, count: converted.length });
    return;
  }

  db.prepare('UPDATE lorebooks SET entries = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(converted),
    now,
    lb.id
  );
  res.json({ ok: true, id: lb.id, name: lb.name, count: converted.length });
});

// Local AI generation bridge for TavernHelper.generate / generateRaw (uses Assistant model)
chatsRouter.post('/:id/th-generate', async (req, res) => {
  try {
    const b = req.body || {};
    const routerCfg = getModelRouterConfig();
    const endpoint = resolveEndpoint(routerCfg, b.useMain ? 'main' : 'assistant');

    let systemPrompt = String(b.systemPrompt || '你是角色扮演辅助生成引擎，请严格按照用户指令输出内容。');
    let userPrompt = String(b.user_input || b.prompt || '');
    if (Array.isArray(b.ordered_prompts)) {
      const sysParts: string[] = [];
      const userParts: string[] = [];
      for (const p of b.ordered_prompts) {
        if (!p || typeof p === 'string') continue;
        if (p.role === 'system' && p.content) sysParts.push(String(p.content));
        else if (p.content) userParts.push(String(p.content));
      }
      if (sysParts.length > 0) systemPrompt = sysParts.join('\n\n');
      if (userParts.length > 0) userPrompt = userParts.join('\n\n');
    }
    if (!userPrompt.trim()) {
      res.status(400).json({ error: '缺少生成提示词' });
      return;
    }

    const text = await completeAssistantTask({
      endpoint,
      systemPrompt,
      userPrompt,
      temperature: typeof b.temperature === 'number' ? b.temperature : 0.7,
      maxTokens: Number(b.max_tokens || 2048),
    });
    res.json({ ok: true, text });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '局部生成失败' });
  }
});
