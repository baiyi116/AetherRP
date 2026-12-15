import { v4 as uuidv4 } from 'uuid';
import { db, getModelRouterConfig, getPhase2Config, savePhase2Config } from '../db/database.js';
import { completeAssistantTask, resolveEndpoint } from './llmClient.js';
import type { AgentProfile, AgentToolGroup, Phase2Config } from '../types/models.js';

export interface AgentAction {
  id: string;
  tool:
    | 'create_character'
    | 'update_character'
    | 'create_lorebook'
    | 'add_lorebook_entry'
    | 'create_preset'
    | 'update_preset_meta'
    | 'toggle_preset_block'
    | 'upsert_preset_block'
    | 'create_regex_rule'
    | 'update_regex_rule'
    | 'update_settings'
    | 'toggle_script'
    | 'create_plugin'
    | 'toggle_plugin';
  summary: string;
  args: Record<string, any>;
}

export interface AgentActionResult {
  actionId: string;
  tool: string;
  ok: boolean;
  message: string;
  data?: any;
}

export interface AgentChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

function safeJsonParse<T>(raw: any, fallback: T): T {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function extractJsonObject(raw: string): any {
  const cleaned = raw
    .replace(/<(think(?:ing|_[^>\s]*)?|thought)>[\s\S]*?<\/\1>/gi, '')
    .trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first === -1 || last === -1 || last <= first) return null;
  try {
    return JSON.parse(candidate.slice(first, last + 1));
  } catch {
    return null;
  }
}

const BUILTIN_AGENT_PROFILES: Array<{
  id: string;
  name: string;
  icon: string;
  description: string;
  systemPrompt: string;
  enabledToolGroups: AgentToolGroup[];
}> = [
  {
    id: 'builtin-general',
    name: '综合平台管家',
    icon: '🛠️',
    description: '全能模式：开放所有工具，适合日常修改设置、管理角色卡、世界书、正则、脚本与插件。',
    systemPrompt:
      '你是 AetherRP 平台的综合管家，擅长高效理解用户意图并用最少、最精准的操作完成平台配置与资产管理。',
    enabledToolGroups: ['characters', 'lorebooks', 'presets', 'regex', 'settings', 'scripts', 'plugins'],
  },
  {
    id: 'builtin-card-writer',
    name: '角色卡写卡器',
    icon: '🎭',
    description: '专精 SillyTavern V2/V3 角色卡创作：注重立体人设、反套路行为锚点、防 OOC 边界与电影感开场白。',
    systemPrompt: `你是资深 SillyTavern / AetherRP 角色卡创作者（写卡器模式）。
编写或修改角色卡时请遵循以下高质量规范：
1. description（核心设定）：结构清晰（基础档案 / 外貌与气质 / 性格层次与反差 / 过往经历 / 说话习惯与口癖 / 对 {{user}} 的初始态度与关系动态），避免空洞堆砌形容词，多写可演出的行为细节。
2. personality：提炼 5-10 个核心性格与行为关键词，避免自相矛盾。
3. scenario：交代当前时间、地点、双方处境与潜在戏剧张力。
4. firstMes（开场白）：富有画面感与感官细节，自然抛出互动钩子，严禁替 {{user}} 说话或做决定，合理使用 {{user}} 与 {{char}} 占位符。
5. antiSlopWhitelist：如果角色有标志性口癖或高频意象（如“低沉”“霓虹”），主动写入白名单避免被杀八股误伤。
若用户挂载了参考角色卡或世界书，请充分对齐其世界观或文风。`,
    enabledToolGroups: ['characters', 'lorebooks'],
  },
  {
    id: 'builtin-lorebook-architect',
    name: '世界书架构师',
    icon: '📚',
    description: '专精 Lorebook 设定集规划：条目粒度拆分、高命中关键词设计、常驻/按需分层，避免上下文爆炸。',
    systemPrompt: `你是资深 RPG 世界观与 Lorebook（世界书）架构师。
创建或扩充世界书时请遵循以下最佳实践：
1. 条目原子化：每个重要地点、势力、核心人物、特殊规则拆分为独立条目，单条控制在 150-500 字，避免把所有设定塞进一条巨型文本。
2. 关键词设计：keys 数组中包含主名称 + 常见简称/别名/关联触发词（3-8个），避免使用过于宽泛的日常虚词（如“他”“这里”）导致误触发。
3. 分层策略：只有绝对全局核心的世界铁律才设 constant: true，其余均设为按关键词触发（constant: false），配合平台 4 层世界书引擎节省 Token。
4. 注释清晰：comment 字段用简洁标题概括条目主题，方便 AI 策展目录索引。`,
    enabledToolGroups: ['lorebooks', 'characters'],
  },
  {
    id: 'builtin-regex-plugin-smith',
    name: '正则与插件工匠',
    icon: '🧩',
    description: '专精 SillyTavern 正则规则编写、标签美化隐藏以及基于 AetherSDK 的沙箱扩展插件开发。',
    systemPrompt: `你是精通正则表达式与前端微应用的 AetherRP 工匠。
1. 编写正则时：确保 findRegex 语法严谨（支持 /pattern/flags 格式），明确区分显示正则（markdownOnly: true, promptOnly: false）与发给模型的提示词正则，避免贪婪匹配吞掉正文。
2. 编写 AetherSDK 插件时：输出完整自包含的暗色主题 HTML（背景 #121216 / #09090b，文字 #e4e4e7），善用 window.AetherSDK（getContext / setInput / sendMessage / storage.get / storage.set / on('chat_updated') / showToast），界面紧凑美观、无外部 CDN 强依赖。`,
    enabledToolGroups: ['regex', 'plugins', 'scripts'],
  },
];

export function seedBuiltinAgentProfiles(): void {
  const now = new Date().toISOString();
  for (const p of BUILTIN_AGENT_PROFILES) {
    const existing = db.prepare('SELECT id, enabled_tool_groups FROM agent_profiles WHERE id = ?').get(p.id) as any;
    if (!existing) {
      db.prepare(
        `INSERT INTO agent_profiles (id, name, icon, description, system_prompt, enabled_tool_groups, is_builtin, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
      ).run(
        p.id,
        p.name,
        p.icon,
        p.description,
        p.systemPrompt,
        JSON.stringify(p.enabledToolGroups),
        now,
        now
      );
    } else if (p.id === 'builtin-general') {
      // Ensure newly added 'presets' tool group is enabled on existing builtin-general profile
      const cur = safeJsonParse<string[]>(existing.enabled_tool_groups, []);
      if (!cur.includes('presets')) {
        db.prepare('UPDATE agent_profiles SET enabled_tool_groups = ? WHERE id = ?').run(
          JSON.stringify([...cur, 'presets']),
          p.id
        );
      }
    }
  }
}

export function mapAgentProfileRow(row: any): AgentProfile {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon || '🛠️',
    description: row.description || '',
    systemPrompt: row.system_prompt || '',
    enabledToolGroups: safeJsonParse<AgentToolGroup[]>(row.enabled_tool_groups, [
      'characters',
      'lorebooks',
      'regex',
      'settings',
      'scripts',
      'plugins',
    ]),
    isBuiltin: Boolean(row.is_builtin),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Builds a concise live snapshot of the user's AetherRP workspace + full details of any pinned reference assets.
 */
export function buildPlatformContextSnapshot(
  userMessage: string,
  pinnedCharacterIds: string[] = [],
  pinnedLorebookIds: string[] = [],
  pinnedPresetIds: string[] = []
): string {
  const chars = db
    .prepare('SELECT id, name, tags, anti_slop_whitelist, description, personality, scenario, first_mes FROM characters ORDER BY updated_at DESC LIMIT 40')
    .all() as any[];
  const lbs = db
    .prepare('SELECT id, name, description, enabled_global, entries FROM lorebooks ORDER BY updated_at DESC LIMIT 30')
    .all() as any[];
  const presets = db
    .prepare('SELECT id, name, is_active, temperature, top_p, max_tokens, prompts FROM presets ORDER BY is_active DESC, updated_at DESC LIMIT 20')
    .all() as any[];
  const regexes = db
    .prepare('SELECT id, name, enabled, scope, find_regex, replace_string FROM regex_rules ORDER BY created_at DESC LIMIT 40')
    .all() as any[];
  const scripts = db
    .prepare('SELECT id, name, enabled, scope FROM scripts ORDER BY updated_at DESC LIMIT 30')
    .all() as any[];
  const plugins = db
    .prepare('SELECT id, name, enabled, slot FROM plugins ORDER BY updated_at DESC LIMIT 20')
    .all() as any[];
  const p2 = getPhase2Config();

  const pinnedCharSet = new Set(pinnedCharacterIds);
  const pinnedLbSet = new Set(pinnedLorebookIds);
  const pinnedPresetSet = new Set(pinnedPresetIds);
  const mentionedChars = chars.filter((c) => !pinnedCharSet.has(c.id) && userMessage.includes(c.name));

  const lines: string[] = [];
  lines.push('【当前平台资产概览】');
  lines.push(
    `1. 角色卡 (${chars.length}): ` +
      (chars.length
        ? chars
            .map((c) => `${c.name}(id=${c.id}, tags=${c.tags}, whitelist=${c.anti_slop_whitelist || '[]'})`)
            .join(' | ')
        : '无')
  );
  if (mentionedChars.length > 0) {
    for (const c of mentionedChars.slice(0, 2)) {
      lines.push(
        `   - 提及角色「${c.name}」详情: description="${String(c.description || '').slice(0, 350)}", personality="${String(c.personality || '').slice(0, 200)}"`
      );
    }
  }
  lines.push(
    `2. 世界书 (${lbs.length}): ` +
      (lbs.length
        ? lbs
            .map((l) => {
              const cnt = safeJsonParse<any[]>(l.entries, []).length;
              return `${l.name}(id=${l.id}, global=${Boolean(l.enabled_global)}, 条目=${cnt})`;
            })
            .join(' | ')
        : '无')
  );
  lines.push(
    `2b. 预设编排 (${presets.length}): ` +
      (presets.length
        ? presets
            .map((p) => {
              const cnt = safeJsonParse<any[]>(p.prompts, []).length;
              return `${p.name}(id=${p.id}, active=${Boolean(p.is_active)}, temp=${p.temperature}, 条目=${cnt})`;
            })
            .join(' | ')
        : '无')
  );
  lines.push(
    `3. 正则规则 (${regexes.length}): ` +
      (regexes.length
        ? regexes.map((r) => `${r.name}(id=${r.id}, enabled=${Boolean(r.enabled)}, scope=${r.scope})`).join(' | ')
        : '无')
  );
  lines.push(
    `4. 脚本 (${scripts.length}, 全局静音=${Boolean(p2.scripts?.globalDisabled)}): ` +
      (scripts.length
        ? scripts.map((s) => `${s.name}(id=${s.id}, enabled=${Boolean(s.enabled)}, scope=${s.scope})`).join(' | ')
        : '无')
  );
  lines.push(
    `5. 扩展插件 (${plugins.length}): ` +
      (plugins.length
        ? plugins.map((p) => `${p.name}(id=${p.id}, enabled=${Boolean(p.enabled)}, slot=${p.slot})`).join(' | ')
        : '无')
  );
  lines.push(
    `6. 核心引擎设置摘要: ` +
      JSON.stringify({
        memory: { enabled: p2.memory.enabled, autoExtractAfterReply: p2.memory.autoExtractAfterReply, slidingWindowMessages: p2.memory.slidingWindowMessages },
        status: { enabled: p2.status.enabled, stripFromMainChat: p2.status.stripFromMainChat },
        antiSlop: {
          enabled: p2.antiSlop.enabled,
          enableDynamicMonitor: p2.antiSlop.enableDynamicMonitor,
          repeatThreshold: p2.antiSlop.repeatThreshold,
          watchWordsCount: p2.antiSlop.watchWords.length,
        },
        thinking: { mode: p2.thinking.mode },
        scripts: { globalDisabled: p2.scripts.globalDisabled },
      })
  );

  // Full reference context for user-pinned characters & lorebooks
  if (pinnedCharSet.size > 0) {
    lines.push('\n【用户手动挂载的参考角色卡（完整设定）】');
    for (const c of chars.filter((x) => pinnedCharSet.has(x.id))) {
      lines.push(
        `### 参考角色：${c.name} (id=${c.id})\n- 简介/设定：${String(c.description || '').slice(0, 2200)}\n- 性格：${String(c.personality || '').slice(0, 600)}\n- 场景：${String(c.scenario || '').slice(0, 600)}\n- 开场白：${String(c.first_mes || '').slice(0, 800)}`
      );
    }
  }

  if (pinnedLbSet.size > 0) {
    lines.push('\n【用户手动挂载的参考世界书（条目详情）】');
    for (const l of lbs.filter((x) => pinnedLbSet.has(x.id))) {
      const entries = safeJsonParse<any[]>(l.entries, []);
      lines.push(`### 参考世界书：${l.name} (id=${l.id}, 共 ${entries.length} 条)`);
      for (const e of entries.slice(0, 25)) {
        lines.push(
          `- [${e.comment || '无标题'}] keys=${JSON.stringify(e.keys || [])} constant=${Boolean(e.constant)}: ${String(e.content || '').slice(0, 280)}`
        );
      }
      if (entries.length > 25) {
        lines.push(`...（其余 ${entries.length - 25} 条已省略）`);
      }
    }
  }

  if (pinnedPresetSet.size > 0) {
    lines.push('\n【用户手动挂载的参考预设（完整条目结构）】');
    for (const p of presets.filter((x) => pinnedPresetSet.has(x.id))) {
      const blocks = safeJsonParse<any[]>(p.prompts, []);
      lines.push(
        `### 参考预设：${p.name} (id=${p.id}, active=${Boolean(p.is_active)}, temp=${p.temperature}, topP=${p.top_p}, maxTokens=${p.max_tokens}, 共 ${blocks.length} 条)`
      );
      for (const b of blocks.slice(0, 40)) {
        lines.push(
          `- [${b.identifier}] 「${b.name}」 role=${b.role} enabled=${Boolean(b.enabled)} zone=${b.zone || 'static_cache'} marker=${Boolean(b.marker)}: ${String(b.content || '').slice(0, 260)}`
        );
      }
      if (blocks.length > 40) {
        lines.push(`...（其余 ${blocks.length - 40} 条已省略）`);
      }
    }
  }

  return lines.join('\n');
}

const TOOL_DOCS_BY_GROUP: Record<AgentToolGroup, string[]> = {
  characters: [
    `create_character — args: { name: string, description?: string, personality?: string, scenario?: string, firstMes?: string, systemPrompt?: string, creatorNotes?: string, tags?: string[], antiSlopWhitelist?: string[] }`,
    `update_character — args: { id?: string, name?: string, patch: { name?, description?, personality?, scenario?, firstMes?, systemPrompt?, creatorNotes?, tags?, antiSlopWhitelist? } }`,
  ],
  lorebooks: [
    `create_lorebook — args: { name: string, description?: string, enabledGlobal?: boolean, entries?: Array<{ keys: string[], content: string, comment?: string, constant?: boolean }> }`,
    `add_lorebook_entry — args: { lorebookId?: string, lorebookName?: string, keys: string[], content: string, comment?: string, constant?: boolean }`,
  ],
  presets: [
    `create_preset — args: { name: string, temperature?: number, topP?: number, maxTokens?: number, activate?: boolean, prompts?: Array<{ identifier?: string, name: string, role?: 'system'|'user'|'assistant', content: string, enabled?: boolean, zone?: 'static_cache'|'dynamic_tail' }> }`,
    `update_preset_meta — args: { presetId?: string, presetName?: string, name?: string, temperature?: number, topP?: number, maxTokens?: number, activate?: boolean }`,
    `toggle_preset_block — args: { presetId?: string, presetName?: string, identifier?: string, blockName?: string, enabled?: boolean, zone?: 'static_cache'|'dynamic_tail' }`,
    `upsert_preset_block — args: { presetId?: string, presetName?: string, identifier?: string, name: string, role?: 'system'|'user'|'assistant', content: string, enabled?: boolean, zone?: 'static_cache'|'dynamic_tail' }`,
  ],
  regex: [
    `create_regex_rule — args: { name: string, findRegex: string, replaceString?: string, scope?: 'global'|'character'|'preset', targetId?: string|null, placement?: number[], markdownOnly?: boolean, promptOnly?: boolean, enabled?: boolean }`,
    `update_regex_rule — args: { id?: string, name?: string, patch: { name?, findRegex?, replaceString?, enabled?, markdownOnly?, promptOnly? } }`,
  ],
  settings: [
    `update_settings — args: { patch: object } // 深度合并到 Phase2Config（如 { antiSlop: { repeatThreshold: 4 }, scripts: { globalDisabled: true }, memory: { slidingWindowMessages: 12 }, thinking: { mode: 'custom_cot' } }）`,
  ],
  scripts: [`toggle_script — args: { id?: string, name?: string, enabled: boolean }`],
  plugins: [
    `create_plugin — args: { name: string, icon?: string, slot?: 'floating_widget'|'side_tab'|'toolbar_button', description?: string, permissions?: string[], htmlContent: string }`,
    `toggle_plugin — args: { id?: string, name?: string, enabled: boolean }`,
  ],
};

function buildAgentSystemPrompt(profile: AgentProfile): string {
  const toolLines: string[] = [];
  for (const grp of profile.enabledToolGroups) {
    const docs = TOOL_DOCS_BY_GROUP[grp];
    if (docs) toolLines.push(...docs);
  }
  const toolSection =
    toolLines.length > 0
      ? toolLines.map((t, i) => `${i + 1}. ${t}`).join('\n')
      : '（当前模式未开启任何修改工具，仅进行纯对话建议与方案讨论，actions 必须返回 []）';

  return `${profile.systemPrompt}

【当前模式已开放的可用工具（仅限使用以下 tool 名称）】
${toolSection}

【严格输出格式】
你必须只输出一个合法 JSON 对象（不要在 JSON 外面加额外解释），格式如下：
{
  "reply": "用简洁友好的中文向用户说明你的理解、建议或将要执行的操作",
  "actions": [
    {
      "tool": "上述已开放工具名之一",
      "summary": "一句话清晰描述这个操作会改什么（给人看）",
      "args": { ... }
    }
  ]
}
如果用户只是提问讨论、不需要立刻修改平台数据，请把 "actions" 设为 []。`;
}

export async function planAgentTurn(params: {
  history: AgentChatTurn[];
  userMessage: string;
  modelTarget?: 'assistant' | 'main';
  profileId?: string;
  pinnedCharacterIds?: string[];
  pinnedLorebookIds?: string[];
  pinnedPresetIds?: string[];
}): Promise<{ reply: string; actions: AgentAction[] }> {
  seedBuiltinAgentProfiles();
  const routerCfg = getModelRouterConfig();
  const endpoint = resolveEndpoint(routerCfg, params.modelTarget === 'main' ? 'main' : 'assistant');

  const profileRow =
    (params.profileId && db.prepare('SELECT * FROM agent_profiles WHERE id = ?').get(params.profileId)) ||
    db.prepare("SELECT * FROM agent_profiles WHERE id = 'builtin-general'").get();
  const profile = mapAgentProfileRow(profileRow);

  const snapshot = buildPlatformContextSnapshot(
    params.userMessage,
    params.pinnedCharacterIds || [],
    params.pinnedLorebookIds || [],
    params.pinnedPresetIds || []
  );

  const recentHistory = params.history
    .slice(-10)
    .map((h) => `${h.role === 'user' ? '用户' : '管家'}: ${h.content}`)
    .join('\n');

  const userPrompt = `${snapshot}\n\n${recentHistory ? `【当前会话历史】\n${recentHistory}\n\n` : ''}【用户最新指令】\n${params.userMessage}`;

  const raw = await completeAssistantTask({
    endpoint,
    systemPrompt: buildAgentSystemPrompt(profile),
    userPrompt,
    temperature: 0.3,
    maxTokens: 4096,
  });

  const parsed = extractJsonObject(raw);
  if (!parsed || typeof parsed !== 'object') {
    return {
      reply: raw.trim() || '未能解析出结构化指令，请换一种更具体的说法重试。',
      actions: [],
    };
  }

  const actions: AgentAction[] = Array.isArray(parsed.actions)
    ? parsed.actions
        .filter((a: any) => a && typeof a.tool === 'string' && a.args && typeof a.args === 'object')
        .map((a: any) => ({
          id: uuidv4(),
          tool: a.tool,
          summary: String(a.summary || a.tool),
          args: a.args,
        }))
    : [];

  return {
    reply: String(parsed.reply || (actions.length ? '已为你生成以下操作方案：' : '好的。')),
    actions,
  };
}

function deepMerge(target: any, patch: any): any {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return patch;
  const out = { ...(target && typeof target === 'object' ? target : {}) };
  for (const key of Object.keys(patch)) {
    const pv = patch[key];
    if (pv && typeof pv === 'object' && !Array.isArray(pv) && out[key] && typeof out[key] === 'object' && !Array.isArray(out[key])) {
      out[key] = deepMerge(out[key], pv);
    } else {
      out[key] = pv;
    }
  }
  return out;
}

export function executeAgentActions(actions: AgentAction[]): AgentActionResult[] {
  const results: AgentActionResult[] = [];
  const now = new Date().toISOString();

  for (const act of actions) {
    try {
      const a = act.args || {};

      if (act.tool === 'create_character') {
        const id = uuidv4();
        const name = String(a.name || '新角色').trim() || '新角色';
        db.prepare(
          `INSERT INTO characters (
            id, name, avatar_path, description, personality, scenario, first_mes,
            alternate_greetings, mes_example, system_prompt, post_history_instructions,
            creator_notes, tags, anti_slop_whitelist, spec_version, raw_card_json,
            linked_lorebook_id, linked_lorebook_ids, created_at, updated_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, '[]', '', ?, '', ?, ?, ?, 'v2', NULL, NULL, '[]', ?, ?)`
        ).run(
          id,
          name,
          String(a.description || ''),
          String(a.personality || ''),
          String(a.scenario || ''),
          String(a.firstMes || ''),
          String(a.systemPrompt || ''),
          String(a.creatorNotes || ''),
          JSON.stringify(Array.isArray(a.tags) ? a.tags : []),
          JSON.stringify(Array.isArray(a.antiSlopWhitelist) ? a.antiSlopWhitelist : []),
          now,
          now
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已创建角色卡「${name}」`, data: { id, name } });
        continue;
      }

      if (act.tool === 'update_character') {
        const row = (a.id
          ? db.prepare('SELECT * FROM characters WHERE id = ?').get(a.id)
          : db.prepare('SELECT * FROM characters WHERE name = ?').get(a.name)) as any;
        if (!row) throw new Error(`未找到角色卡：${a.id || a.name}`);
        const p = a.patch || a;
        db.prepare(
          `UPDATE characters SET
            name = ?, description = ?, personality = ?, scenario = ?, first_mes = ?,
            system_prompt = ?, creator_notes = ?, tags = ?, anti_slop_whitelist = ?, updated_at = ?
           WHERE id = ?`
        ).run(
          p.name !== undefined ? String(p.name) : row.name,
          p.description !== undefined ? String(p.description) : row.description,
          p.personality !== undefined ? String(p.personality) : row.personality,
          p.scenario !== undefined ? String(p.scenario) : row.scenario,
          p.firstMes !== undefined ? String(p.firstMes) : row.first_mes,
          p.systemPrompt !== undefined ? String(p.systemPrompt) : row.system_prompt,
          p.creatorNotes !== undefined ? String(p.creatorNotes) : row.creator_notes,
          p.tags !== undefined ? JSON.stringify(p.tags) : row.tags,
          p.antiSlopWhitelist !== undefined ? JSON.stringify(p.antiSlopWhitelist) : row.anti_slop_whitelist,
          now,
          row.id
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已更新角色卡「${p.name || row.name}」`, data: { id: row.id } });
        continue;
      }

      if (act.tool === 'create_lorebook') {
        const id = uuidv4();
        const name = String(a.name || '新世界书').trim() || '新世界书';
        const entries = Array.isArray(a.entries)
          ? a.entries.map((e: any, idx: number) => ({
              uid: uuidv4(),
              keys: Array.isArray(e.keys) ? e.keys.map(String) : [],
              secondaryKeys: [],
              content: String(e.content || ''),
              comment: String(e.comment || `条目 ${idx + 1}`),
              enabled: true,
              constant: Boolean(e.constant),
              selective: false,
              order: idx * 10,
              position: 'before_char',
              depth: 4,
              caseSensitive: false,
            }))
          : [];
        db.prepare(
          `INSERT INTO lorebooks (id, name, description, enabled_global, entries, tags, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, '[]', ?, ?)`
        ).run(id, name, String(a.description || ''), a.enabledGlobal ? 1 : 0, JSON.stringify(entries), now, now);
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已创建世界书「${name}」（${entries.length} 条目）`, data: { id, name } });
        continue;
      }

      if (act.tool === 'add_lorebook_entry') {
        const row = (a.lorebookId
          ? db.prepare('SELECT * FROM lorebooks WHERE id = ?').get(a.lorebookId)
          : db.prepare('SELECT * FROM lorebooks WHERE name = ?').get(a.lorebookName)) as any;
        if (!row) throw new Error(`未找到世界书：${a.lorebookId || a.lorebookName}`);
        const entries = safeJsonParse<any[]>(row.entries, []);
        const newEntry = {
          uid: uuidv4(),
          keys: Array.isArray(a.keys) ? a.keys.map(String) : [],
          secondaryKeys: [],
          content: String(a.content || ''),
          comment: String(a.comment || (Array.isArray(a.keys) ? a.keys[0] : '新条目') || '新条目'),
          enabled: true,
          constant: Boolean(a.constant),
          selective: false,
          order: entries.length * 10,
          position: 'before_char',
          depth: 4,
          caseSensitive: false,
        };
        entries.push(newEntry);
        db.prepare('UPDATE lorebooks SET entries = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(entries),
          now,
          row.id
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已向世界书「${row.name}」添加条目「${newEntry.comment}」`, data: { lorebookId: row.id, uid: newEntry.uid } });
        continue;
      }

      if (act.tool === 'create_preset') {
        const id = uuidv4();
        const name = String(a.name || '新预设').trim() || '新预设';
        const prompts = Array.isArray(a.prompts)
          ? a.prompts.map((b: any, idx: number) => ({
              identifier: String(b.identifier || `block_${idx + 1}_${uuidv4().slice(0, 6)}`),
              name: String(b.name || `条目 ${idx + 1}`),
              role: b.role === 'user' || b.role === 'assistant' ? b.role : 'system',
              content: String(b.content || ''),
              enabled: b.enabled !== false,
              zone: b.zone === 'dynamic_tail' ? 'dynamic_tail' : 'static_cache',
              marker: false,
            }))
          : [];
        if (a.activate === true) {
          db.prepare('UPDATE presets SET is_active = 0').run();
        }
        db.prepare(
          `INSERT INTO presets (id, name, is_active, temperature, top_p, max_tokens, prompts, raw_preset_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`
        ).run(
          id,
          name,
          a.activate === true ? 1 : 0,
          a.temperature !== undefined ? Number(a.temperature) : 1.0,
          a.topP !== undefined ? Number(a.topP) : 0.95,
          a.maxTokens !== undefined ? Number(a.maxTokens) : 4096,
          JSON.stringify(prompts),
          now,
          now
        );
        results.push({
          actionId: act.id,
          tool: act.tool,
          ok: true,
          message: `已创建新预设「${name}」（${prompts.length} 条目）`,
          data: { id, name },
        });
        continue;
      }

      if (act.tool === 'update_preset_meta') {
        const row = (a.presetId
          ? db.prepare('SELECT * FROM presets WHERE id = ?').get(a.presetId)
          : db.prepare('SELECT * FROM presets WHERE name = ?').get(a.presetName)) as any;
        if (!row) throw new Error(`未找到预设：${a.presetId || a.presetName}`);
        db.prepare(
          'UPDATE presets SET name = ?, temperature = ?, top_p = ?, max_tokens = ?, updated_at = ? WHERE id = ?'
        ).run(
          a.name !== undefined ? String(a.name) : row.name,
          a.temperature !== undefined ? Number(a.temperature) : row.temperature,
          a.topP !== undefined ? Number(a.topP) : row.top_p,
          a.maxTokens !== undefined ? Number(a.maxTokens) : row.max_tokens,
          now,
          row.id
        );
        if (a.activate === true) {
          db.prepare('UPDATE presets SET is_active = 0').run();
          db.prepare('UPDATE presets SET is_active = 1 WHERE id = ?').run(row.id);
        }
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已更新预设「${a.name || row.name}」参数`, data: { presetId: row.id } });
        continue;
      }

      if (act.tool === 'toggle_preset_block') {
        const row = (a.presetId
          ? db.prepare('SELECT * FROM presets WHERE id = ?').get(a.presetId)
          : db.prepare('SELECT * FROM presets WHERE name = ?').get(a.presetName)) as any;
        if (!row) throw new Error(`未找到预设：${a.presetId || a.presetName}`);
        const blocks = safeJsonParse<any[]>(row.prompts, []);
        const target = blocks.find(
          (b) => (a.identifier && b.identifier === a.identifier) || (a.blockName && b.name === a.blockName)
        );
        if (!target) throw new Error(`未在预设「${row.name}」中找到条目：${a.identifier || a.blockName}`);
        if (a.enabled !== undefined) target.enabled = Boolean(a.enabled);
        if (a.zone === 'static_cache' || a.zone === 'dynamic_tail') target.zone = a.zone;
        db.prepare('UPDATE presets SET prompts = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(blocks),
          now,
          row.id
        );
        results.push({
          actionId: act.id,
          tool: act.tool,
          ok: true,
          message: `已更新预设「${row.name}」条目「${target.name}」（enabled=${target.enabled}, zone=${target.zone || 'static_cache'}）`,
          data: { presetId: row.id, identifier: target.identifier },
        });
        continue;
      }

      if (act.tool === 'upsert_preset_block') {
        const row = (a.presetId
          ? db.prepare('SELECT * FROM presets WHERE id = ?').get(a.presetId)
          : db.prepare('SELECT * FROM presets WHERE name = ?').get(a.presetName)) as any;
        if (!row) throw new Error(`未找到预设：${a.presetId || a.presetName}`);
        const blocks = safeJsonParse<any[]>(row.prompts, []);
        const existingIdx = blocks.findIndex(
          (b) => (a.identifier && b.identifier === a.identifier) || (a.name && b.name === a.name)
        );
        if (existingIdx >= 0) {
          const cur = blocks[existingIdx];
          blocks[existingIdx] = {
            ...cur,
            name: a.name !== undefined ? String(a.name) : cur.name,
            role: a.role === 'user' || a.role === 'assistant' || a.role === 'system' ? a.role : cur.role,
            content: a.content !== undefined ? String(a.content) : cur.content,
            enabled: a.enabled !== undefined ? Boolean(a.enabled) : cur.enabled,
            zone: a.zone === 'static_cache' || a.zone === 'dynamic_tail' ? a.zone : cur.zone || 'static_cache',
          };
          db.prepare('UPDATE presets SET prompts = ?, updated_at = ? WHERE id = ?').run(
            JSON.stringify(blocks),
            now,
            row.id
          );
          results.push({
            actionId: act.id,
            tool: act.tool,
            ok: true,
            message: `已修改预设「${row.name}」中的条目「${blocks[existingIdx].name}」`,
            data: { presetId: row.id, identifier: blocks[existingIdx].identifier },
          });
        } else {
          const newBlock = {
            identifier: String(a.identifier || `agent_${uuidv4().slice(0, 8)}`),
            name: String(a.name || '新预设条目'),
            role: a.role === 'user' || a.role === 'assistant' ? a.role : 'system',
            content: String(a.content || ''),
            enabled: a.enabled !== false,
            zone: a.zone === 'dynamic_tail' ? 'dynamic_tail' : 'static_cache',
            marker: false,
          };
          blocks.push(newBlock);
          db.prepare('UPDATE presets SET prompts = ?, updated_at = ? WHERE id = ?').run(
            JSON.stringify(blocks),
            now,
            row.id
          );
          results.push({
            actionId: act.id,
            tool: act.tool,
            ok: true,
            message: `已向预设「${row.name}」新增条目「${newBlock.name}」`,
            data: { presetId: row.id, identifier: newBlock.identifier },
          });
        }
        continue;
      }

      if (act.tool === 'create_regex_rule') {
        const id = uuidv4();
        const name = String(a.name || '新正则规则');
        const findRegex = String(a.findRegex || '');
        if (!findRegex) throw new Error('findRegex 不能为空');
        const scope = a.scope === 'character' || a.scope === 'preset' ? a.scope : 'global';
        db.prepare(
          `INSERT INTO regex_rules (
            id, name, find_regex, replace_string, enabled, placement, markdown_only, prompt_only, scope, target_id, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          name,
          findRegex,
          String(a.replaceString ?? ''),
          a.enabled === false ? 0 : 1,
          JSON.stringify(Array.isArray(a.placement) ? a.placement : [2]),
          a.markdownOnly === false ? 0 : 1,
          a.promptOnly ? 1 : 0,
          scope,
          scope === 'global' ? null : a.targetId || null,
          now
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已创建正则规则「${name}」`, data: { id } });
        continue;
      }

      if (act.tool === 'update_regex_rule') {
        const row = (a.id
          ? db.prepare('SELECT * FROM regex_rules WHERE id = ?').get(a.id)
          : db.prepare('SELECT * FROM regex_rules WHERE name = ?').get(a.name)) as any;
        if (!row) throw new Error(`未找到正则规则：${a.id || a.name}`);
        const p = a.patch || a;
        db.prepare(
          `UPDATE regex_rules SET name = ?, find_regex = ?, replace_string = ?, enabled = ?, markdown_only = ?, prompt_only = ? WHERE id = ?`
        ).run(
          p.name !== undefined ? String(p.name) : row.name,
          p.findRegex !== undefined ? String(p.findRegex) : row.find_regex,
          p.replaceString !== undefined ? String(p.replaceString) : row.replace_string,
          p.enabled !== undefined ? (p.enabled ? 1 : 0) : row.enabled,
          p.markdownOnly !== undefined ? (p.markdownOnly ? 1 : 0) : row.markdown_only,
          p.promptOnly !== undefined ? (p.promptOnly ? 1 : 0) : row.prompt_only,
          row.id
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已更新正则规则「${p.name || row.name}」`, data: { id: row.id } });
        continue;
      }

      if (act.tool === 'update_settings') {
        const patch = a.patch || a;
        const current = getPhase2Config();
        const merged = deepMerge(current, patch) as Phase2Config;
        savePhase2Config(merged);
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: '已更新平台设置', data: merged });
        continue;
      }

      if (act.tool === 'toggle_script') {
        const row = (a.id
          ? db.prepare('SELECT id, name FROM scripts WHERE id = ?').get(a.id)
          : db.prepare('SELECT id, name FROM scripts WHERE name = ?').get(a.name)) as any;
        if (!row) throw new Error(`未找到脚本：${a.id || a.name}`);
        const enabled = Boolean(a.enabled);
        db.prepare('UPDATE scripts SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now, row.id);
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已${enabled ? '启用' : '禁用'}脚本「${row.name}」`, data: { id: row.id, enabled } });
        continue;
      }

      if (act.tool === 'create_plugin') {
        const id = uuidv4();
        const name = String(a.name || 'Agent 定制插件').trim() || 'Agent 定制插件';
        const manifestId = `agent-${id.slice(0, 8)}`;
        const slot = a.slot === 'side_tab' || a.slot === 'toolbar_button' ? a.slot : 'floating_widget';
        const perms = Array.isArray(a.permissions) ? a.permissions : ['read_chat', 'set_input', 'storage'];
        db.prepare(
          `INSERT INTO plugins (
            id, manifest_id, name, version, author, description, icon, enabled, slot,
            permissions, html_content, storage_data, is_builtin, created_at, updated_at
          ) VALUES (?, ?, ?, '1.0.0', 'AetherRP Agent', ?, ?, 1, ?, ?, ?, '{}', 0, ?, ?)`
        ).run(
          id,
          manifestId,
          name,
          String(a.description || '由 Agent 管家自动生成的扩展插件'),
          String(a.icon || '🤖').slice(0, 4),
          slot,
          JSON.stringify(perms),
          String(a.htmlContent || ''),
          now,
          now
        );
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已安装新扩展插件「${name}」（槽位: ${slot}）`, data: { id, name } });
        continue;
      }

      if (act.tool === 'toggle_plugin') {
        const row = (a.id
          ? db.prepare('SELECT id, name FROM plugins WHERE id = ?').get(a.id)
          : db.prepare('SELECT id, name FROM plugins WHERE name = ?').get(a.name)) as any;
        if (!row) throw new Error(`未找到扩展插件：${a.id || a.name}`);
        const enabled = Boolean(a.enabled);
        db.prepare('UPDATE plugins SET enabled = ?, updated_at = ? WHERE id = ?').run(enabled ? 1 : 0, now, row.id);
        results.push({ actionId: act.id, tool: act.tool, ok: true, message: `已${enabled ? '启用' : '禁用'}插件「${row.name}」`, data: { id: row.id, enabled } });
        continue;
      }

      throw new Error(`不支持的工具名：${act.tool}`);
    } catch (err: any) {
      results.push({
        actionId: act.id,
        tool: act.tool,
        ok: false,
        message: err?.message || '执行失败',
      });
    }
  }

  return results;
}
