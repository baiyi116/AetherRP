import type {
  AssembledPromptItem,
  AssembledPromptResult,
  CharacterCard,
  ChatMessage,
  Lorebook,
  ModelEndpoint,
  Persona,
  Phase2Config,
  Preset,
  PresetPromptBlock,
  RegexRule,
} from '../types/models.js';
import { evaluateLorebooks4Layer } from './lorebookEngine.js';
import { buildMemoryPromptBlock } from './memoryEngine.js';
import { extractStatusBlocksFromText, getAllCustomTagNames } from './statusEngine.js';
import { buildDirectorPromptBlocks } from './directorEngine.js';
import { buildAntiSlopBlock } from './antiSlopEngine.js';
import { applyRegexRules } from './regexEngine.js';
import { evaluateEjsTemplate } from './ejsEngine.js';
import { getLatestChatVariables } from './mvuEngine.js';

/**
 * Approximate token estimator (handles Chinese ~1.5 chars/token and English ~4 chars/token).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0x4e00 && code <= 0x9fff) cjk++;
  }
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk * 0.75 + nonCjk * 0.28);
}

/**
 * Parse a SillyTavern OpenAI Settings Preset JSON into our clean PresetPromptBlock[] structure.
 */
export function parseSillyTavernPreset(raw: Record<string, any>, fallbackName: string): {
  name: string;
  temperature: number;
  topP: number;
  maxTokens: number;
  prompts: PresetPromptBlock[];
} {
  const promptMap = new Map<string, any>();
  for (const p of raw.prompts || []) {
    if (p && p.identifier) promptMap.set(p.identifier, p);
  }

  const orderList: Array<{ identifier: string; enabled: boolean }> =
    (raw.prompt_order || []).find((o: any) => o.character_id === 100001)?.order ||
    (raw.prompt_order || [])[0]?.order ||
    [];

  const orderedIdentifiers = new Set<string>();
  const blocks: PresetPromptBlock[] = [];
  let seenChatHistory = false;

  for (const item of orderList) {
    const p = promptMap.get(item.identifier);
    if (!p) continue;
    orderedIdentifiers.add(item.identifier);
    if (item.identifier === 'chatHistory') seenChatHistory = true;

    const injPos: 0 | 1 = p.injection_position === 1 ? 1 : 0;
    const role: 'system' | 'user' | 'assistant' =
      p.role === 'user' || p.role === 'assistant' ? p.role : 'system';

    blocks.push({
      identifier: String(p.identifier),
      name: String(p.name || p.identifier),
      role,
      content: String(p.content || ''),
      enabled: Boolean(item.enabled),
      marker: Boolean(p.marker),
      injectionPosition: injPos,
      injectionDepth: Number(p.injection_depth ?? 4),
      zone: injPos === 1 || seenChatHistory ? 'dynamic_tail' : 'static_cache',
    });
  }

  // Append any unreferenced prompts as disabled
  for (const p of raw.prompts || []) {
    if (!p?.identifier || orderedIdentifiers.has(p.identifier)) continue;
    blocks.push({
      identifier: String(p.identifier),
      name: String(p.name || p.identifier),
      role: p.role === 'user' || p.role === 'assistant' ? p.role : 'system',
      content: String(p.content || ''),
      enabled: false,
      marker: Boolean(p.marker),
      injectionPosition: p.injection_position === 1 ? 1 : 0,
      injectionDepth: Number(p.injection_depth ?? 4),
      zone: p.injection_position === 1 ? 'dynamic_tail' : 'static_cache',
    });
  }

  return {
    name: String(raw.name || fallbackName),
    temperature: Number(raw.temperature ?? 1.0),
    topP: Number(raw.top_p ?? 0.95),
    maxTokens: Number(raw.openai_max_tokens ?? 4096),
    prompts: blocks,
  };
}

export function applyBasicMacros(
  text: string,
  ctx: {
    charName: string;
    userName: string;
    persona: string;
    description: string;
    personality: string;
    scenario: string;
    vars: Map<string, string>;
  }
): string {
  if (!text) return '';
  let out = text;
  // Remove ST comments {{// ...}}
  out = out.replace(/\{\{\/\/[\s\S]*?\}\}/g, '');
  // Handle {{setvar::name::value}} and {{setglobalvar::name::value}}
  out = out.replace(/\{\{set(?:global)?var::([^:}]+)::([\s\S]*?)\}\}/gi, (_m, k, v) => {
    ctx.vars.set(String(k).trim(), String(v));
    return '';
  });
  // Handle {{addvar::name::value}}
  out = out.replace(/\{\{add(?:global)?var::([^:}]+)::([\s\S]*?)\}\}/gi, (_m, k, v) => {
    const key = String(k).trim();
    const cur = ctx.vars.get(key) ?? '';
    const numCur = Number(cur);
    const numAdd = Number(v);
    if (cur !== '' && !Number.isNaN(numCur) && !Number.isNaN(numAdd)) {
      ctx.vars.set(key, String(numCur + numAdd));
    } else {
      ctx.vars.set(key, `${cur}${v}`);
    }
    return '';
  });
  // Handle {{getvar::name}} and {{getglobalvar::name}}
  out = out.replace(/\{\{get(?:global)?var::([^}]+)\}\}/gi, (_m, k) => ctx.vars.get(String(k).trim()) ?? '');
  // Handle {{random::a,b,c,...}} (used by Kemini Aether-fr & modern presets)
  out = out.replace(/\{\{random::([^}]+)\}\}/gi, (_m, list) => {
    const items = String(list)
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (items.length === 0) return '';
    return items[Math.floor(Math.random() * items.length)];
  });
  // Handle {{roll XdY}} (e.g. {{roll 1d999999}} or {{roll 2d6}})
  out = out.replace(/\{\{roll\s+(\d+)d(\d+)\}\}/gi, (_m, cntStr, sidesStr) => {
    const count = Math.max(1, Math.min(20, Number(cntStr) || 1));
    const sides = Math.max(2, Math.min(10000000, Number(sidesStr) || 6));
    let total = 0;
    for (let i = 0; i < count; i++) {
      total += Math.floor(Math.random() * sides) + 1;
    }
    return String(total);
  });
  // Basic standard macros (including legacy <char> and <user>)
  out = out
    .replace(/\{\{char\}\}|<char>/gi, ctx.charName)
    .replace(/\{\{user\}\}|<user>/gi, ctx.userName)
    .replace(/\{\{persona\}\}/gi, ctx.persona)
    .replace(/\{\{description\}\}/gi, ctx.description)
    .replace(/\{\{personality\}\}/gi, ctx.personality)
    .replace(/\{\{scenario\}\}/gi, ctx.scenario)
    .replace(/\{\{newline\}\}/gi, '\n')
    .replace(/\{\{space\}\}/gi, ' ')
    .replace(/\{\{trim\}\}/gi, '');

  return out;
}

export async function assemblePrompt(params: {
  chatId?: string;
  character: CharacterCard;
  persona: Persona | null;
  preset: Preset;
  lorebooks: Lorebook[];
  messages: ChatMessage[];
  regexRules: RegexRule[];
  contextLimit: number;
  phase2Config: Phase2Config;
  curatorEndpoint?: ModelEndpoint | null;
  skipAiCurator?: boolean;
  preTurnJudgeNote?: string;
  webSearchContext?: { query: string; summary: string } | null;
}): Promise<AssembledPromptResult> {
  const {
    chatId,
    character,
    persona,
    preset,
    lorebooks,
    messages,
    regexRules,
    contextLimit,
    phase2Config,
    curatorEndpoint,
    skipAiCurator,
    preTurnJudgeNote,
    webSearchContext,
  } = params;
  const userName = persona?.name || 'User';
  const personaDesc = persona?.description || '';
  const vars = new Map<string, string>();

  const macroCtx = {
    charName: character.name,
    userName,
    persona: personaDesc,
    description: character.description,
    personality: character.personality,
    scenario: character.scenario,
    vars,
  };

  // Evaluate 4-Layer Lorebook Engine on recent 6 messages
  const activeTexts = messages.map((m) => m.swipes[m.activeSwipe] ?? '');
  const recentScanText = activeTexts.slice(-6).join('\n');
  const lbEval = await evaluateLorebooks4Layer({
    lorebooks,
    recentMessagesText: recentScanText,
    phase2Config,
    curatorEndpoint,
    skipAiCurator,
  });
  const triggered = lbEval.triggered;

  const chatStatData = chatId ? getLatestChatVariables(chatId) : {};
  const renderMacroAndEjs = (raw: string) =>
    evaluateEjsTemplate(applyBasicMacros(raw, macroCtx), {
      statData: chatStatData,
      charName: character.name,
      userName,
    });

  const wiBefore = triggered
    .filter((t) => t.entry.position === 'before_char' || t.entry.position === 'top_static')
    .map((t) => renderMacroAndEjs(t.entry.content))
    .join('\n\n');

  const wiAfter = triggered
    .filter((t) => t.entry.position === 'after_char')
    .map((t) => renderMacroAndEjs(t.entry.content))
    .join('\n\n');

  const wiAtDepth = triggered.filter((t) => t.entry.position === 'at_depth');

  // Build character block
  const charBlockParts: string[] = [];
  if (character.description) charBlockParts.push(`[角色设定: ${character.name}]\n${character.description}`);
  if (character.personality) charBlockParts.push(`[性格特征]\n${character.personality}`);
  if (character.scenario) charBlockParts.push(`[当前背景/场景]\n${character.scenario}`);
  const charFullText = renderMacroAndEjs(charBlockParts.join('\n\n'));

  const staticItems: AssembledPromptItem[] = [];
  const dynamicAfterHistoryItems: AssembledPromptItem[] = [];
  const depthInjections: Array<{ depth: number; item: AssembledPromptItem }> = [];

  for (const t of wiAtDepth) {
    const content = renderMacroAndEjs(t.entry.content).trim();
    if (!content) continue;
    depthInjections.push({
      depth: t.entry.depth,
      item: {
        role: t.entry.role,
        content,
        source: `世界书:${t.lorebookName}/${t.entry.title} (@D${t.entry.depth})`,
        zone: 'dynamic_tail',
        estimatedTokens: estimateTokens(content),
      },
    });
  }

  let passedHistory = false;
  for (const block of preset.prompts) {
    if (!block.enabled) continue;

    if (block.identifier === 'chatHistory') {
      passedHistory = true;
      continue;
    }

    // Handle ST built-in marker identifiers
    let content = '';
    let source = `预设:${block.name}`;

    if (block.identifier === 'worldInfoBefore') {
      content = wiBefore;
      source = '世界书 (角色设定前)';
    } else if (block.identifier === 'worldInfoAfter') {
      content = wiAfter;
      source = '世界书 (动态注入区)';
    } else if (block.identifier === 'charDescription') {
      content = charFullText;
      source = `角色卡:${character.name}`;
    } else if (block.identifier === 'charPersonality') {
      // Already merged in charDescription if charDescription is enabled
      continue;
    } else if (block.identifier === 'scenario') {
      continue;
    } else if (block.identifier === 'personaDescription') {
      content = personaDesc ? applyBasicMacros(`[用户人设: ${userName}]\n${personaDesc}`, macroCtx) : '';
      source = `用户人设:${userName}`;
    } else if (block.identifier === 'dialogueExamples') {
      content = character.mesExample ? applyBasicMacros(`[对话风格示例]\n${character.mesExample}`, macroCtx) : '';
      source = '角色对话示例';
    } else if (block.marker) {
      continue;
    } else {
      content = applyBasicMacros(block.content, macroCtx);
    }

    content = content.trim();
    if (!content) continue;

    const item: AssembledPromptItem = {
      role: block.role,
      content,
      source: block.injectionPosition === 1 ? `${source} (@D${block.injectionDepth})` : source,
      zone: block.injectionPosition === 1 || passedHistory || block.zone === 'dynamic_tail' ? 'dynamic_tail' : 'static_cache',
      estimatedTokens: estimateTokens(content),
    };

    if (block.injectionPosition === 1) {
      depthInjections.push({ depth: block.injectionDepth, item });
    } else if (passedHistory) {
      dynamicAfterHistoryItems.push(item);
    } else {
      staticItems.push(item);
    }
  }

  // Also include character postHistoryInstructions if present
  if (character.postHistoryInstructions.trim()) {
    const phi = applyBasicMacros(character.postHistoryInstructions, macroCtx).trim();
    if (phi) {
      dynamicAfterHistoryItems.push({
        role: 'system',
        content: phi,
        source: `角色卡尾部指令`,
        zone: 'dynamic_tail',
        estimatedTokens: estimateTokens(phi),
      });
    }
  }

  // Director Engine & Custom Controllable Thinking blocks (dynamic tail, preserves Static Cache!)
  if (chatId) {
    const directorBlocks = buildDirectorPromptBlocks(chatId, phase2Config, preTurnJudgeNote);
    for (const dbItem of directorBlocks) {
      dynamicAfterHistoryItems.push({
        role: 'system',
        content: dbItem.content,
        source: dbItem.source,
        zone: 'dynamic_tail',
        estimatedTokens: estimateTokens(dbItem.content),
      });
    }
  }

  // Hybrid Static + Dynamic Anti-Slop ("杀八股") Guard
  if (phase2Config.antiSlop?.enabled) {
    const slop = buildAntiSlopBlock({
      messages,
      config: phase2Config.antiSlop,
      characterWhitelist: character.antiSlopWhitelist || [],
    });
    if (slop.promptText) {
      dynamicAfterHistoryItems.push({
        role: 'system',
        content: slop.promptText,
        source:
          slop.overusedWords.length > 0
            ? `杀八股卫士 (动态拦截 ${slop.overusedWords.length} 个高频词)`
            : '杀八股卫士 (静态基础层)',
        zone: 'dynamic_tail',
        estimatedTokens: estimateTokens(slop.promptText),
      });
    }
  }

  // User Preference Profile (if enabled)
  if (phase2Config.userPreferences?.enabled && phase2Config.userPreferences.profileText?.trim()) {
    const prefText = `[玩家偏好档案 — 请在贴合角色人设前提下参考]\n${phase2Config.userPreferences.profileText.trim()}`;
    dynamicAfterHistoryItems.push({
      role: 'system',
      content: prefText,
      source: '玩家偏好档案',
      zone: 'dynamic_tail',
      estimatedTokens: estimateTokens(prefText),
    });
  }

  // Live Web Search Reference Card ("狐搜")
  if (webSearchContext?.summary?.trim()) {
    const wsText = `[实时联网检索参考资料 (关键词: ${webSearchContext.query})]\n${webSearchContext.summary.trim()}`;
    dynamicAfterHistoryItems.push({
      role: 'system',
      content: wsText,
      source: `实时联网参考 (${webSearchContext.query})`,
      zone: 'dynamic_tail',
      estimatedTokens: estimateTokens(wsText),
    });
  }

  // Dual-Track Memory Block (injected cleanly right before chat history in dynamic zone)
  const memoryItems: AssembledPromptItem[] = [];
  if (chatId && phase2Config.memory?.enabled) {
    const memoryText = buildMemoryPromptBlock({
      chatId,
      recentText: recentScanText,
      maxEvents: phase2Config.memory.maxInjectedEvents || 20,
      maxEntities: phase2Config.memory.maxInjectedEntities || 10,
    });
    if (memoryText) {
      memoryItems.push({
        role: 'system',
        content: memoryText,
        source: '双轨记忆引擎 (事件账本 + 实体表)',
        zone: 'dynamic_tail',
        estimatedTokens: estimateTokens(memoryText),
      });
    }
  }

  // Calculate remaining token budget for chat history
  const fixedTokens =
    staticItems.reduce((s, i) => s + i.estimatedTokens, 0) +
    memoryItems.reduce((s, i) => s + i.estimatedTokens, 0) +
    dynamicAfterHistoryItems.reduce((s, i) => s + i.estimatedTokens, 0) +
    depthInjections.reduce((s, d) => s + d.item.estimatedTokens, 0);

  const historyBudget = Math.max(2048, contextLimit - fixedTokens - preset.maxTokens);

  // Sliding window: when memory is enabled & slidingWindowMessages > 0, keep only the latest N raw messages
  const windowLimit =
    phase2Config.memory?.enabled && phase2Config.memory.slidingWindowMessages > 0
      ? phase2Config.memory.slidingWindowMessages
      : messages.length;
  const startIdx = Math.max(0, messages.length - windowLimit);

  // Trim oldest messages if exceeding budget; also strip old status blocks beyond keepRecentInPrompt!
  const keepRecentStatus = phase2Config.status?.enabled ? phase2Config.status.keepRecentInPrompt : 999;
  const customStatusTags = phase2Config.status?.enabled ? getAllCustomTagNames() : [];
  const historyItems: AssembledPromptItem[] = [];
  let usedHistoryTokens = 0;

  for (let i = messages.length - 1; i >= startIdx; i--) {
    const msg = messages[i];
    const rawText = msg.swipes[msg.activeSwipe] ?? '';
    const placement = msg.role === 'user' ? 1 : 2;
    let processed = applyRegexRules(rawText, regexRules, { mode: 'prompt', placement });

    // Strip redundant status blocks from older assistant messages so main LLM context stays clean
    const distFromEnd = messages.length - 1 - i;
    if (msg.role === 'assistant' && phase2Config.status?.enabled && distFromEnd >= keepRecentStatus) {
      processed = extractStatusBlocksFromText(processed, customStatusTags).cleanText;
    }

    const tokens = estimateTokens(processed);

    if (usedHistoryTokens + tokens > historyBudget && historyItems.length > 0) {
      break;
    }
    usedHistoryTokens += tokens;
    historyItems.unshift({
      role: msg.role === 'system' ? 'system' : msg.role,
      content: processed,
      source: `历史消息 #${i + 1}`,
      zone: 'history',
      estimatedTokens: tokens,
    });
  }

  // Insert @D depth injections into historyItems
  const mergedHistory = [...historyItems];
  const sortedDepth = [...depthInjections].sort((a, b) => b.depth - a.depth);
  for (const inj of sortedDepth) {
    const insertIdx = Math.max(0, mergedHistory.length - inj.depth);
    mergedHistory.splice(insertIdx, 0, inj.item);
  }

  const finalMessages = [...staticItems, ...memoryItems, ...mergedHistory, ...dynamicAfterHistoryItems];
  const staticTokens = finalMessages.filter((m) => m.zone === 'static_cache').reduce((s, m) => s + m.estimatedTokens, 0);
  const historyTokens = finalMessages.filter((m) => m.zone === 'history').reduce((s, m) => s + m.estimatedTokens, 0);
  const dynamicTokens = finalMessages.filter((m) => m.zone === 'dynamic_tail').reduce((s, m) => s + m.estimatedTokens, 0);

  return {
    messages: finalMessages,
    totalEstimatedTokens: staticTokens + historyTokens + dynamicTokens,
    staticTokens,
    historyTokens,
    dynamicTokens,
    triggeredLorebookEntries: triggered.map((t) => ({
      lorebookName: t.lorebookName,
      uid: t.entry.uid,
      title: t.entry.title,
      reason: t.reason,
      matchedKey: t.matchedKey,
      score: t.score,
    })),
    curatorDroppedEntries: lbEval.droppedByCurator,
    curatorNote: lbEval.curatorNote,
  };
}
