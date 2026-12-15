import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config } from '../db/database.js';
import { completeAssistantTask, resolveEndpoint } from './llmClient.js';
import { getEffectivePrompt } from './promptRegistry.js';
import type {
  CharacterCard,
  ChatDirectorState,
  ChatMessage,
  LiveOutline6D,
  OutlineNode,
  Persona,
  Phase2Config,
  WorldClockState,
} from '../types/models.js';

const DEFAULT_WORLD_CLOCK: WorldClockState = {
  date: '',
  time: '',
  weather: '',
  location: '',
  presentCharacters: [],
  locked: false,
};

const DEFAULT_LIVE_OUTLINE: LiveOutline6D = {
  mainProgress: '',
  completedEvents: '',
  currentStage: '',
  nextStage: '',
  foreshadowing: '',
  plotDirection: '',
};

export function getChatDirectorState(chatId: string): ChatDirectorState {
  const row = db.prepare('SELECT * FROM chat_director_state WHERE chat_id = ?').get(chatId) as any;
  if (!row) {
    return {
      chatId,
      liveOutline: { ...DEFAULT_LIVE_OUTLINE },
      outline: [],
      pacing: 'normal',
      tone: '',
      povRule: '',
      shortTermGuidance: '',
      tempDirective: '',
      tempDirectiveOnce: true,
      worldClock: { ...DEFAULT_WORLD_CLOCK },
      pendingNudge: '',
      lastJudgeNote: '',
      updatedAt: new Date().toISOString(),
    };
  }
  return {
    chatId: row.chat_id,
    liveOutline: { ...DEFAULT_LIVE_OUTLINE, ...JSON.parse(row.live_outline || '{}') },
    outline: JSON.parse(row.outline || '[]'),
    pacing: ['slow', 'normal', 'fast', 'climax'].includes(row.pacing) ? row.pacing : 'normal',
    tone: row.tone || '',
    povRule: row.pov_rule || '',
    shortTermGuidance: row.short_term_guidance || '',
    tempDirective: row.temp_directive || '',
    tempDirectiveOnce: Boolean(row.temp_directive_once),
    worldClock: { ...DEFAULT_WORLD_CLOCK, ...JSON.parse(row.world_clock || '{}') },
    pendingNudge: row.pending_nudge || '',
    lastJudgeNote: row.last_judge_note || '',
    updatedAt: row.updated_at,
  };
}

export function saveChatDirectorState(chatId: string, patch: Partial<ChatDirectorState>): ChatDirectorState {
  const current = getChatDirectorState(chatId);
  const next: ChatDirectorState = {
    ...current,
    ...patch,
    chatId,
    liveOutline: patch.liveOutline ? { ...current.liveOutline, ...patch.liveOutline } : current.liveOutline,
    worldClock: patch.worldClock ? { ...current.worldClock, ...patch.worldClock } : current.worldClock,
    updatedAt: new Date().toISOString(),
  };

  db.prepare(
    `INSERT OR REPLACE INTO chat_director_state (
      chat_id, live_outline, outline, pacing, tone, pov_rule, short_term_guidance,
      temp_directive, temp_directive_once, world_clock, pending_nudge, last_judge_note, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    chatId,
    JSON.stringify(next.liveOutline),
    JSON.stringify(next.outline || []),
    next.pacing,
    next.tone || '',
    next.povRule || '',
    next.shortTermGuidance || '',
    next.tempDirective || '',
    next.tempDirectiveOnce ? 1 : 0,
    JSON.stringify(next.worldClock),
    next.pendingNudge || '',
    next.lastJudgeNote || '',
    next.updatedAt
  );
  return next;
}

export function copyDirectorToBranch(parentChatId: string, newChatId: string): void {
  const row = db.prepare('SELECT * FROM chat_director_state WHERE chat_id = ?').get(parentChatId) as any;
  if (!row) return;
  db.prepare(
    `INSERT OR REPLACE INTO chat_director_state (
      chat_id, live_outline, outline, pacing, tone, pov_rule, short_term_guidance,
      temp_directive, temp_directive_once, world_clock, pending_nudge, last_judge_note, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newChatId,
    row.live_outline || '{}',
    row.outline || '[]',
    row.pacing || 'normal',
    row.tone || '',
    row.pov_rule || '',
    row.short_term_guidance || '',
    row.temp_directive || '',
    row.temp_directive_once ?? 1,
    row.world_clock || '{}',
    row.pending_nudge || '',
    row.last_judge_note || '',
    new Date().toISOString()
  );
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

function formatRecentDialogue(messages: ChatMessage[], characterName: string, userName: string, count = 5): string {
  return messages
    .slice(-count)
    .map((m) => {
      const sp = m.role === 'user' ? userName : characterName;
      const t = (m.swipes[m.activeSwipe] ?? '')
        .replace(/<(think(?:ing|_[^>\s]*)?|thought)>[\s\S]*?<\/\1>/gi, '')
        .trim();
      return `[${sp}]: ${t.slice(0, 950)}`;
    })
    .join('\n\n');
}

/**
 * AI Generate or Revise Dual-Layer Live Outline (6D 狐构 dashboard + macro arcs).
 */
export async function generateOrReviseOutline(params: {
  chatId: string;
  character: CharacterCard;
  userName: string;
  recentMessages: ChatMessage[];
  userInstruction: string;
  mode: 'generate' | 'revise';
}): Promise<ChatDirectorState> {
  const { chatId, character, userName, recentMessages, userInstruction, mode } = params;
  const state = getChatDirectorState(chatId);
  const routerCfg = getModelRouterConfig();
  const phase2Cfg = getPhase2Config();
  const endpoint = resolveEndpoint(routerCfg, 'assistant');

  const dialogue = formatRecentDialogue(recentMessages, character.name, userName, 6);
  const payload = {
    mode,
    character: {
      name: character.name,
      description: character.description.slice(0, 1200),
      scenario: character.scenario.slice(0, 600),
    },
    currentLiveOutline: state.liveOutline,
    currentArcs: state.outline,
    pacing: state.pacing,
    tone: state.tone,
    userRequest: userInstruction || (mode === 'generate' ? '请根据角色设定与当前开局生成一套有张力但不按头的主线大纲' : '请顺着最新剧情进展重修大纲'),
    recentDialogue: dialogue,
  };

  const raw = await completeAssistantTask({
    endpoint: resolveEndpoint(routerCfg, 'outline'),
    systemPrompt: getEffectivePrompt('outline_generate'),
    userPrompt: JSON.stringify(payload),
    temperature: 0.55,
    maxTokens: 3000,
    retries: phase2Cfg.lorebook.autoRetryCount,
  });

  const parsed = extractJsonObject(raw);
  if (!parsed || (!parsed.liveOutline && !Array.isArray(parsed.outline))) {
    throw new Error(`大纲生成/修改未能解析有效 JSON（返回前120字：${raw.slice(0, 120)}）`);
  }

  const nextLive: LiveOutline6D = parsed.liveOutline
    ? {
        mainProgress: String(parsed.liveOutline.mainProgress ?? state.liveOutline.mainProgress),
        completedEvents: String(parsed.liveOutline.completedEvents ?? state.liveOutline.completedEvents),
        currentStage: String(parsed.liveOutline.currentStage ?? state.liveOutline.currentStage),
        nextStage: String(parsed.liveOutline.nextStage ?? state.liveOutline.nextStage),
        foreshadowing: String(parsed.liveOutline.foreshadowing ?? state.liveOutline.foreshadowing),
        plotDirection: String(parsed.liveOutline.plotDirection ?? state.liveOutline.plotDirection),
      }
    : state.liveOutline;

  const nextArcs: OutlineNode[] = Array.isArray(parsed.outline)
    ? parsed.outline.map((a: any, idx: number) => ({
        id: `arc_${Date.now()}_${idx}`,
        title: String(a.title || `第${idx + 1}幕`),
        description: String(a.description || ''),
        status: ['pending', 'active', 'done', 'diverged'].includes(a.status) ? a.status : 'pending',
      }))
    : state.outline;

  return saveChatDirectorState(chatId, { liveOutline: nextLive, outline: nextArcs });
}

/**
 * Background async rolling update of the 6D Live Outline (狐构 style, zero main-chat pollution!).
 */
export async function rollLiveOutlineAfterReply(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
}): Promise<LiveOutline6D> {
  const { chatId, characterName, userName, recentMessages } = params;
  const state = getChatDirectorState(chatId);
  const routerCfg = getModelRouterConfig();
  const phase2Cfg = getPhase2Config();
  const endpoint = resolveEndpoint(routerCfg, 'outline');

  const dialogue = formatRecentDialogue(recentMessages, characterName, userName, 4);
  const raw = await completeAssistantTask({
    endpoint,
    systemPrompt: getEffectivePrompt('outline_roll'),
    userPrompt: JSON.stringify({
      previousLiveOutline: state.liveOutline,
      macroArcs: state.outline,
      latestDialogue: dialogue,
    }),
    temperature: 0.2,
    maxTokens: 1500,
    retries: phase2Cfg.lorebook.autoRetryCount,
  });

  const parsed = extractJsonObject(raw);
  if (!parsed) return state.liveOutline;

  const nextLive: LiveOutline6D = {
    mainProgress: typeof parsed.mainProgress === 'string' ? parsed.mainProgress : state.liveOutline.mainProgress,
    completedEvents:
      typeof parsed.completedEvents === 'string' ? parsed.completedEvents : state.liveOutline.completedEvents,
    currentStage: typeof parsed.currentStage === 'string' ? parsed.currentStage : state.liveOutline.currentStage,
    nextStage: typeof parsed.nextStage === 'string' ? parsed.nextStage : state.liveOutline.nextStage,
    foreshadowing: typeof parsed.foreshadowing === 'string' ? parsed.foreshadowing : state.liveOutline.foreshadowing,
    plotDirection: typeof parsed.plotDirection === 'string' ? parsed.plotDirection : state.liveOutline.plotDirection,
  };
  saveChatDirectorState(chatId, { liveOutline: nextLive });
  return nextLive;
}

/**
 * Generate 3 Short-Term Plot Guidance options (for the next 3-8 turns).
 */
export async function generatePlotNudges(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
}): Promise<Array<{ style: string; title: string; instruction: string }>> {
  const { chatId, characterName, userName, recentMessages } = params;
  const state = getChatDirectorState(chatId);
  const routerCfg = getModelRouterConfig();
  const phase2Cfg = getPhase2Config();
  const endpoint = resolveEndpoint(routerCfg, 'outline');

  const dialogue = formatRecentDialogue(recentMessages, characterName, userName, 5);
  const activeArc = state.outline.find((o) => o.status === 'active');
  const raw = await completeAssistantTask({
    endpoint,
    systemPrompt: getEffectivePrompt('director_nudge'),
    userPrompt: JSON.stringify({
      pacing: state.pacing,
      tone: state.tone,
      worldClock: state.worldClock,
      liveOutline: state.liveOutline,
      activeArc: activeArc || null,
      recentDialogue: dialogue,
    }),
    temperature: 0.65,
    maxTokens: 2048,
    retries: phase2Cfg.lorebook.autoRetryCount,
  });

  const parsed = extractJsonObject(raw);
  const list = Array.isArray(parsed?.options) ? parsed.options : [];
  if (list.length === 0) {
    throw new Error(`未能解析有效的短期导向（返回前100字：${raw.slice(0, 100)}）`);
  }
  return list.slice(0, 3).map((x: any) => ({
    style: String(x.style || '导向'),
    title: String(x.title || '剧情方向'),
    instruction: String(x.instruction || ''),
  }));
}

/**
 * AI Assist Input ("AI 帮答 / 代输入"):
 * Turns a user's brief intent (or empty prompt) into an immersive in-character user turn based on Persona + context.
 */
export async function assistUserInput(params: {
  chatId: string;
  characterName: string;
  persona: Persona | null;
  recentMessages: ChatMessage[];
  intent: string;
}): Promise<string> {
  const { chatId, characterName, persona, recentMessages, intent } = params;
  const state = getChatDirectorState(chatId);
  const routerCfg = getModelRouterConfig();
  const phase2Cfg = getPhase2Config();
  const endpoint = resolveEndpoint(routerCfg, 'assistInput');

  const userName = persona?.name || '主角';
  const dialogue = formatRecentDialogue(recentMessages, characterName, userName, 4);

  const out = await completeAssistantTask({
    endpoint,
    systemPrompt: getEffectivePrompt('assist_input', { user: userName, char: characterName }),
    userPrompt: JSON.stringify({
      playerPersona: { name: userName, description: persona?.description || '' },
      shortTermGuidance: state.shortTermGuidance || undefined,
      playerIntent: intent.trim() || '顺着当前剧情自然回应，推进互动',
      recentDialogue: dialogue,
    }),
    temperature: 0.75,
    maxTokens: 1024,
    retries: phase2Cfg.lorebook.autoRetryCount,
  });

  return out.trim();
}

/**
 * Pre-Turn Independent Judge ("狐裁" mode):
 * Runs BEFORE the main model speaks, checking custom CoT steps & outputting a concise action blueprint.
 */
export async function runPreTurnJudge(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
  phase2Config: Phase2Config;
}): Promise<string> {
  const { chatId, characterName, userName, recentMessages, phase2Config } = params;
  const state = getChatDirectorState(chatId);
  const routerCfg = getModelRouterConfig();
  const endpoint = resolveEndpoint(routerCfg, 'preTurnJudge');

  const activeSteps = (phase2Config.thinking?.customSteps || []).filter((s) => s.enabled && s.instruction.trim());
  const checklist = activeSteps.map((s, i) => `${i + 1}. 【${s.name}】${s.instruction}`).join('\n');
  const dialogue = formatRecentDialogue(recentMessages, characterName, userName, 5);

  const note = await completeAssistantTask({
    endpoint,
    systemPrompt: `${getEffectivePrompt('pre_turn_judge')}\n${checklist}`,
    userPrompt: JSON.stringify({
      worldClock: state.worldClock,
      liveOutline: state.liveOutline,
      shortTermGuidance: state.shortTermGuidance,
      tempDirective: state.tempDirective,
      recentDialogue: dialogue,
    }),
    temperature: 0.25,
    maxTokens: 1500,
    retries: phase2Config.lorebook.autoRetryCount,
  });

  const clean = note.trim();
  if (clean) {
    saveChatDirectorState(chatId, { lastJudgeNote: clean });
  }
  return clean;
}

/**
 * Incrementally update the authoritative World Clock & Scene Tracker after an assistant reply.
 */
export async function syncWorldClockAfterReply(params: {
  chatId: string;
  characterName: string;
  userName: string;
  recentMessages: ChatMessage[];
}): Promise<WorldClockState> {
  const { chatId, characterName, userName, recentMessages } = params;
  const state = getChatDirectorState(chatId);
  if (state.worldClock.locked) return state.worldClock;

  const routerCfg = getModelRouterConfig();
  const phase2Cfg = getPhase2Config();
  const endpoint = resolveEndpoint(routerCfg, 'worldClock');

  const dialogue = formatRecentDialogue(recentMessages, characterName, userName, 3);
  const raw = await completeAssistantTask({
    endpoint,
    systemPrompt: getEffectivePrompt('world_clock_sync'),
    userPrompt: JSON.stringify({
      previousClock: state.worldClock,
      latestDialogue: dialogue,
    }),
    temperature: 0.1,
    maxTokens: 1024,
    retries: phase2Cfg.lorebook.autoRetryCount,
  });

  const parsed = extractJsonObject(raw);
  if (!parsed) return state.worldClock;

  const nextClock: WorldClockState = {
    date: typeof parsed.date === 'string' ? parsed.date : state.worldClock.date,
    time: typeof parsed.time === 'string' ? parsed.time : state.worldClock.time,
    weather: typeof parsed.weather === 'string' ? parsed.weather : state.worldClock.weather,
    location: typeof parsed.location === 'string' ? parsed.location : state.worldClock.location,
    presentCharacters: Array.isArray(parsed.presentCharacters)
      ? parsed.presentCharacters.map(String).filter(Boolean)
      : state.worldClock.presentCharacters,
    locked: state.worldClock.locked,
  };

  saveChatDirectorState(chatId, { worldClock: nextClock });
  return nextClock;
}

/**
 * Build prompt blocks for the Director Engine & Custom Controllable Thinking (CoT / Pre-turn Judge).
 */
export function buildDirectorPromptBlocks(
  chatId: string,
  phase2Config: Phase2Config,
  preTurnJudgeNote?: string
): Array<{ source: string; content: string }> {
  const blocks: Array<{ source: string; content: string }> = [];
  const state = getChatDirectorState(chatId);

  if (phase2Config.director?.enabled) {
    // 1. Authoritative World Clock & Scene Anchor
    const wc = state.worldClock;
    const clockParts: string[] = [];
    if (wc.date || wc.time) clockParts.push(`时间：${[wc.date, wc.time].filter(Boolean).join(' ')}`);
    if (wc.weather) clockParts.push(`天气/环境：${wc.weather}`);
    if (wc.location) clockParts.push(`当前地点：${wc.location}`);
    if (wc.presentCharacters.length > 0) clockParts.push(`在场人物：${wc.presentCharacters.join('、')}`);
    if (clockParts.length > 0) {
      blocks.push({
        source: '导演引擎 · 权威时间与场景锚点',
        content: `[权威时间与场景锚点 — 严格遵守，禁止时间错乱或角色瞬移]\n${clockParts.join('\n')}`,
      });
    }

    // 2. Dual-Layer Live Outline + Pacing + Short-Term Guidance + Temp Directive
    const dirLines: string[] = [];
    const pacingMap: Record<string, string> = {
      slow: '慢热细腻（放慢时间流逝，注重日常互动、环境与微表情描写）',
      normal: '自然均衡（张弛有度，顺着角色动机自然推进）',
      fast: '紧凑明快（减少冗长铺垫，加快事件进展与冲突交锋）',
      climax: '高潮爆发（拉满戏剧张力与情感冲击，重点回收伏笔）',
    };
    if (state.pacing && state.pacing !== 'normal') {
      dirLines.push(`剧情节奏：${pacingMap[state.pacing]}`);
    }
    if (state.tone.trim()) dirLines.push(`氛围基调：${state.tone.trim()}`);
    if (state.povRule.trim()) dirLines.push(`叙事视角要求：${state.povRule.trim()}`);

    // 6D Live Outline (狐构式实时进度)
    const lo = state.liveOutline;
    const loLines: string[] = [];
    if (lo.mainProgress) loLines.push(`主线进度：${lo.mainProgress}`);
    if (lo.currentStage) loLines.push(`当前阶段：${lo.currentStage}`);
    if (lo.nextStage) loLines.push(`下一阶段：${lo.nextStage}`);
    if (lo.completedEvents) loLines.push(`已完成事件：${lo.completedEvents}`);
    if (lo.foreshadowing) loLines.push(`伏笔状态：${lo.foreshadowing}`);
    if (lo.plotDirection) loLines.push(`剧情走向：${lo.plotDirection}`);
    if (loLines.length > 0) {
      dirLines.push(`实时大纲进度：\n${loLines.join('\n')}`);
    }

    // Macro Outline Arcs
    const activeArcs = state.outline.filter((o) => o.status === 'active');
    const nextArc = state.outline.find((o) => o.status === 'pending');
    if (activeArcs.length > 0 || nextArc) {
      const arcText = [
        ...activeArcs.map((a) => `【当前幕】${a.title}：${a.description}`),
        ...(nextArc ? [`【下一幕预告】${nextArc.title}：${nextArc.description}`] : []),
      ].join('\n');
      dirLines.push(`宏观分幕蓝图（若玩家偏离则顺应玩家选择，绝不生硬按头）：\n${arcText}`);
    }

    if (state.shortTermGuidance.trim()) {
      dirLines.push(`短期剧情导向（近几轮方向）：${state.shortTermGuidance.trim()}`);
    }
    if (state.pendingNudge.trim()) {
      dirLines.push(`本轮推进补充：${state.pendingNudge.trim()}`);
    }
    if (state.tempDirective.trim()) {
      dirLines.push(`临时导演指令（本轮高优先级）：${state.tempDirective.trim()}`);
    }

    if (dirLines.length > 0) {
      blocks.push({
        source: '导演引擎 · 双层大纲与节奏指导',
        content: `[本轮导演指导]\n${dirLines.join('\n')}`,
      });
    }
  }

  // 3. Thinking / CoT Modes
  const thinking = phase2Config.thinking;
  if (thinking?.mode === 'custom_cot') {
    const activeSteps = (thinking.customSteps || []).filter((s) => s.enabled && s.instruction.trim());
    if (activeSteps.length > 0) {
      const stepsText = activeSteps.map((s, idx) => `${idx + 1}. 【${s.name}】${s.instruction}`).join('\n');
      blocks.push({
        source: '思维链拼装器 · 自定义可控思考',
        content: `[输出前内部思考协议]\n在输出正文前，请先在 <think_director> 与 </think_director> 标签内按以下清单逐项完成简明推演，然后再在标签外输出正式剧情正文：\n${stepsText}`,
      });
    }
  } else if (thinking?.mode === 'pre_turn_judge' && preTurnJudgeNote?.trim()) {
    blocks.push({
      source: '前置独立裁判蓝图',
      content: `[前置导演裁判蓝图 — 请直接按此蓝图撰写高质量正文，无需再重复长篇思维链]\n${preTurnJudgeNote.trim()}`,
    });
  }

  return blocks;
}

// Keep uuid import used cleanly for future node creation
export { uuidv4 };
