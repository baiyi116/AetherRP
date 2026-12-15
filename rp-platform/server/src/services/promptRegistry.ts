import { db } from '../db/database.js';

export type BuiltinPromptKey =
  | 'memory_extract'
  | 'outline_generate'
  | 'outline_roll'
  | 'director_nudge'
  | 'assist_input'
  | 'pre_turn_judge'
  | 'world_clock_sync'
  | 'lorebook_catalog'
  | 'lorebook_curator'
  | 'status_analyze'
  | 'web_search_decide';

export interface BuiltinPromptSpec {
  key: BuiltinPromptKey;
  category: 'director' | 'memory' | 'lorebook' | 'status';
  name: string;
  description: string;
  placeholders: string[];
  defaultPrompt: string;
}

export const BUILTIN_PROMPT_SPECS: BuiltinPromptSpec[] = [
  {
    key: 'memory_extract',
    category: 'memory',
    name: '双轨记忆提炼（事件 + 实体 + 防全知）',
    description: '每轮对话后在后台提炼客观剧情事件（含在场知情者）与角色/物品/地点实体属性。',
    placeholders: [],
    defaultPrompt: `你是角色扮演后台场记与记忆官。请根据最新对话，完成两项任务：
1. event：提炼1条极简客观事件记录（只记事实不加华丽修辞）：timeLabel(时间)、location(地点)、participants(在场人物数组，用于防全知信息隔离)、summary(1-2句客观事实)、foreshadowing(新产生或推进的伏笔，没有则留空字符串)。
2. entityPatches：仅针对本轮「发生变化或新出现」的人物、重要物品、地点或未回收伏笔，输出增量补丁数组（不要重复输出没变化的实体！）。每项格式：{"op":"upsert"|"delete","category":"character"|"item"|"location"|"foreshadow"|"other","name":"实体名","changes":{"属性名":"最新值"}}。
只输出严格 JSON：{"event": {...}, "entityPatches": [...]}`,
  },
  {
    key: 'outline_generate',
    category: 'director',
    name: '双层活体大纲生成 / 修订',
    description: '导演台一键生成或按你的修改意见重构「六维实时进度」与「宏观章节大纲」。',
    placeholders: [],
    defaultPrompt: `你是资深互动小说与角色扮演总编剧（双层活体大纲引擎）。
请根据角色设定、近期剧情与用户要求，输出严格合法的 JSON 对象（不要任何多余说明）：
{
  "liveOutline": {
    "mainProgress": "用1-2句总结故事整体主线推进到哪里",
    "completedEvents": "已发生的关键里程碑事件（简明分号分隔）",
    "currentStage": "当前所处阶段与核心矛盾/氛围",
    "nextStage": "接下来1-3轮最自然的剧情切入点",
    "foreshadowing": "当前尚未回收的伏笔/悬念/角色秘密",
    "plotDirection": "整体剧情基调与演变方向"
  },
  "outline": [
    { "title": "章节标题", "description": "20-60字章节要点", "status": "done|active|pending|diverged" }
  ]
}
注意：outline 控制在 4~6 个清晰阶段；至少有一个节点为 active。`,
  },
  {
    key: 'outline_roll',
    category: 'director',
    name: '六维进度滚动更新',
    description: '每轮对话后由副手模型滚动刷新六维进度仪表盘，顺应真实剧情分叉。',
    placeholders: [],
    defaultPrompt: `你是角色扮演实时大纲记录官。请根据最新一轮对话，滚动更新六维进度仪表盘（保持简洁，若剧情偏离旧规划则以最新实际剧情为准）。
严格只输出合法 JSON 对象：
{
  "mainProgress": "一句话总结主线当前进度",
  "completedEvents": "已完成的重点事件（简短汇总）",
  "currentStage": "当前所处阶段与正在发生的事",
  "nextStage": "下一小步自然发展预期",
  "foreshadowing": "未回收伏笔与待揭晓悬念",
  "plotDirection": "当前剧情走势与基调"
}`,
  },
  {
    key: 'director_nudge',
    category: 'director',
    name: '短期剧情导向建议（3方向）',
    description: '结合大纲与节奏，为未来 3~8 轮构思 3 个不同走向的短期剧情导向。',
    placeholders: [],
    defaultPrompt: `你是资深角色扮演剧情导演。请结合当前大纲、六维进度与节奏，为「未来 3~8 轮的短期剧情导向」设计 3 个不同方向（每条 1-2 句话，具体可执行，不替玩家做决定）：
1) 日常/情感深化方向；2) 剧情/线索推进方向；3) 意外/张力转折方向。
只输出严格 JSON：{"options":[{"style":"日常深化","title":"简短标题","instruction":"未来几轮的短期剧情导向"},...]}`,
  },
  {
    key: 'assist_input',
    category: 'director',
    name: 'AI 帮答 / 玩家代输入',
    description: '站在玩家视角，将简短行动意图扩写成沉浸自然的行动与对白。',
    placeholders: ['{{user}}', '{{char}}'],
    defaultPrompt: `你是角色扮演「AI 帮答 / 代输入」助手。请你完全站在玩家角色「{{user}}」的视角，结合玩家人设与当前对话，直接写出下一轮玩家要发送的行动与对白（1~3段，自然沉浸、有互动钩子、绝不替 AI 角色「{{char}}」做反应或抢话）。不要输出任何解释或前后缀，直接输出正文。`,
  },
  {
    key: 'pre_turn_judge',
    category: 'director',
    name: '独立前置导演裁判',
    description: '在主模型开拍前，先由独立副手模型按自检清单完成简明导演推演并交给主模型执行。',
    placeholders: [],
    defaultPrompt: `你是独立前置导演裁判。主模型马上要撰写下一段剧情，请你在开拍前严格按以下清单完成简明裁判推演，输出一份不超过 300 字的【本轮开拍导演备忘】，直接给主模型参考执行（不要写小说正文，只写精准导演要点）。`,
  },
  {
    key: 'world_clock_sync',
    category: 'director',
    name: '世界时钟与场景校验官',
    description: '每轮对话后校验权威日期、时间、天气、地点与在场人物，防止时空错乱。',
    placeholders: [],
    defaultPrompt: `你是世界时钟与场景校验官。请根据最新对话，更新权威时间与场景状态（保持时间自然流逝，绝不随意倒流或跳天，除非剧情明确说明）。
严格只输出合法 JSON：
{"date":"日期","time":"时间","weather":"天气","location":"当前具体地点","presentCharacters":["当前在场角色名"]}`,
  },
  {
    key: 'lorebook_catalog',
    category: 'lorebook',
    name: '世界书目录简介生成',
    description: '为每条世界书条目生成 15~30 字精炼摘要，供 Layer 4 AI 策展低成本检索。',
    placeholders: [],
    defaultPrompt: `你是世界书目录索引员。请为输入的每条世界书条目生成一句 15~30 字的精炼中文简介，准确概括该条目的核心设定（人物/地点/规则/事件）。严格输出 JSON 对象：{"summaries": {"uid": "精炼简介"}}`,
  },
  {
    key: 'lorebook_curator',
    category: 'lorebook',
    name: '世界书 Layer 4 AI 策展审校',
    description: '在常驻/关键词/语义三层触发后，由副手模型剔除误触发条目并补漏关键条目。',
    placeholders: [],
    defaultPrompt: `你是角色扮演世界书审校员（Layer 4）。
你会收到：1) 最近对话内容；2) 前三层规则已触发的世界书条目列表；3) 尚未触发的世界书简介目录。
请你判断：
- dropIds：前三层触发的条目中，哪些明显是误触发/与当前剧情完全无关的，列出它们的 id；
- addIds：未触发目录中，哪些是当前剧情实际需要但前面漏掉的（最多补 3 条），列出它们的 id；
- note：用一句话简短说明本次审校结果。
只返回严格 JSON：{"dropIds": [], "addIds": [], "note": ""}`,
  },
  {
    key: 'status_analyze',
    category: 'status',
    name: '独立状态栏推演分析官',
    description: '根据自定义状态模板与可选绑定世界书规则，在后台独立输出最新状态 JSON。',
    placeholders: [],
    defaultPrompt: `你是角色扮演后台独立状态分析官。请严格根据状态栏规则分析最新对话，输出更新后的状态 JSON 对象（不要输出任何额外解释，只输出合法 JSON）。`,
  },
  {
    key: 'web_search_decide',
    category: 'director',
    name: '实时联网搜索自动触发判断',
    description: '发送消息前判断本轮对话是否涉及需要联网补充的现实冷门/时效知识。',
    placeholders: [],
    defaultPrompt: `判断用户的角色扮演输入是否需要实时联网查询现实世界资料/冷门专有名词/最新信息。如果纯属虚构剧情或日常对话则不需要。严格只输出 JSON：{"needSearch": true/false, "query": "精简中文搜索关键词"}`,
  },
];

export function getCustomPromptOverrides(): Record<string, string> {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('custom_prompts') as
    | { value: string }
    | undefined;
  if (!row) return {};
  try {
    const parsed = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCustomPromptOverrides(overrides: Record<string, string>): Record<string, string> {
  const validKeys = new Set<string>(BUILTIN_PROMPT_SPECS.map((s) => s.key));
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(overrides || {})) {
    if (validKeys.has(k) && typeof v === 'string' && v.trim()) {
      cleaned[k] = v.trim();
    }
  }
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run(
    'custom_prompts',
    JSON.stringify(cleaned)
  );
  return cleaned;
}

export function listPromptSpecsWithOverrides() {
  const overrides = getCustomPromptOverrides();
  return BUILTIN_PROMPT_SPECS.map((spec) => {
    const customPrompt = overrides[spec.key] || '';
    return {
      ...spec,
      customPrompt,
      isCustomized: Boolean(customPrompt),
    };
  });
}

export function getEffectivePrompt(
  key: BuiltinPromptKey,
  vars?: Record<string, string>
): string {
  const overrides = getCustomPromptOverrides();
  const spec = BUILTIN_PROMPT_SPECS.find((s) => s.key === key);
  let text = overrides[key]?.trim() || spec?.defaultPrompt || '';
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), v);
    }
  }
  return text;
}
