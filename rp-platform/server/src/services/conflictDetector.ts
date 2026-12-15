import type { ConflictWarning, Phase2Config, Preset, RegexRule, ScriptItem } from '../types/models.js';

/**
 * Zero-token static scanner that detects overlapping functionality between
 * imported Presets / Regex rules and enabled native AetherRP Phase 2 features.
 * Strictly advisory (never force-disables anything).
 */
export function detectFeatureConflicts(params: {
  preset?: Preset | null;
  regexRules: RegexRule[];
  scripts?: ScriptItem[];
  phase2Config: Phase2Config;
}): ConflictWarning[] {
  const { preset, regexRules, scripts = [], phase2Config } = params;
  const warnings: ConflictWarning[] = [];

  if (preset) {
    const enabledBlocks = preset.prompts.filter((b) => b.enabled && !b.marker && b.content.trim());

    // 1. Overlap with Native Dual-Track Memory Engine
    if (phase2Config.memory?.enabled) {
      for (const b of enabledBlocks) {
        const text = `${b.name} ${b.content.slice(0, 300)}`;
        if (/总结|摘要|记忆表|表格更新|剧情回顾|summary|memory\s*table/i.test(text)) {
          warnings.push({
            id: `mem:${preset.id}:${b.identifier}`,
            category: 'memory',
            severity: 'warning',
            title: `预设条目「${b.name}」与原生双轨记忆引擎可能重叠`,
            detail:
              '你已开启平台原生「双轨记忆引擎」，该预设条目也要求主模型在正文里输出总结/记忆表，同时开启可能额外消耗 Token 或分散正文注意力。',
            sourceType: 'preset_block',
            sourceId: preset.id,
            blockIdentifier: b.identifier,
            sourceName: `${preset.name} / ${b.name}`,
          });
        }
      }
    }

    // 2. Overlap with Native Open Status Center (independent_llm mode)
    if (phase2Config.status?.enabled && phase2Config.status?.autoAnalyzeAfterReply) {
      for (const b of enabledBlocks) {
        const text = `${b.name} ${b.content.slice(0, 300)}`;
        if (/状态栏|位置信息|时间与地点|属性面板|好感面板|status\s*bar|<status|body_record/i.test(text)) {
          warnings.push({
            id: `status:${preset.id}:${b.identifier}`,
            category: 'status',
            severity: 'info',
            title: `预设条目「${b.name}」与原生独立状态推演可能重叠`,
            detail:
              '你已开启后台副手「独立状态推演」，同时该预设也要求主模型在正文中输出状态栏。若你偏好保留预设原版状态栏，可忽略本提示（状态中心会自动剥离并展示它）。',
            sourceType: 'preset_block',
            sourceId: preset.id,
            blockIdentifier: b.identifier,
            sourceName: `${preset.name} / ${b.name}`,
          });
        }
      }
    }

    // 3. Static Cache zone polluted by dynamic macros
    const dynStaticBlocks = enabledBlocks.filter(
      (b) =>
        b.zone === 'static_cache' &&
        /\{\{(random|roll|time|date|weekday|idle_duration|getvar|setvar)/i.test(b.content)
    );
    if (dynStaticBlocks.length > 0) {
      warnings.push({
        id: `cache:${preset.id}:dyn_static`,
        category: 'cache',
        severity: 'info',
        title: `预设「${preset.name}」的静态缓存区包含 ${dynStaticBlocks.length} 条动态宏条目`,
        detail: `条目如「${dynStaticBlocks
          .slice(0, 3)
          .map((x) => x.name)
          .join('、')}」位于静态缓存区但含动态变量/随机宏，可能降低 Gemini / Claude 的前缀缓存命中率。可将它们改为「动态注入区」或保持现状。`,
        sourceType: 'preset_block',
        sourceId: preset.id,
        blockIdentifier: dynStaticBlocks[0].identifier,
        sourceName: preset.name,
      });
    }
  }

  // 4. Regex rules hiding <think> blocks (conflicts with native collapsible thinking renderer)
  for (const r of regexRules) {
    if (!r.enabled || r.promptOnly) continue;
    if (/think|thought|思维链|思考/i.test(`${r.name} ${r.findRegex}`) && r.replaceString.trim() === '') {
      warnings.push({
        id: `think:${r.id}`,
        category: 'thinking',
        severity: 'warning',
        title: `正则「${r.name}」会直接抹除思维链，与原生思维链折叠重叠`,
        detail:
          '平台已原生支持自动识别并折叠 <think> / <think_fox~> 等思维链卡片；启用清空思维链的显示正则会导致无法点击展开查看思考内容。',
        sourceType: 'regex_rule',
        sourceId: r.id,
        sourceName: r.name,
      });
    }
  }

  // 5. Enabled scripts overlapping native AetherRP features (skipped if global script mute is on)
  if (!phase2Config.scripts?.globalDisabled) {
    for (const s of scripts) {
      if (!s.enabled || !s.nativeOverlapHint) continue;
      warnings.push({
        id: `script:${s.id}`,
        category: 'script',
        severity: 'info',
        title: `脚本「${s.name}」与平台原生功能存在重叠`,
        detail: s.nativeOverlapHint,
        sourceType: 'script',
        sourceId: s.id,
        sourceName: s.name,
      });
    }
  }

  return warnings;
}
