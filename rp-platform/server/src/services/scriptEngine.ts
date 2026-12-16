import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import type { ScriptButtonItem, ScriptItem, ScriptScope } from '../types/models.js';

export interface ParsedTavernScript {
  externalId: string;
  name: string;
  info: string;
  content: string;
  enabled: boolean;
  buttonsEnabled: boolean;
  buttons: ScriptButtonItem[];
  data: Record<string, any>;
}

/**
 * Parse SillyTavern TavernHelper script payloads across all known real-world formats:
 * 1) Card/Preset `extensions.tavern_helper = [["scripts", [...]], ...]` (tuple array)
 * 2) Card/Preset `extensions.tavern_helper = { scripts: [...] }` (object)
 * 3) Standalone exported JSON: `{ scripts: [...] }`, `[...]`, or single `{ type: "script", ... }`
 */
export function extractTavernHelperScripts(rawInput: any): ParsedTavernScript[] {
  if (!rawInput || typeof rawInput !== 'object') return [];

  const root = rawInput.data && typeof rawInput.data === 'object' ? rawInput.data : rawInput;
  const ext = root.extensions || rawInput.extensions;
  const candidate = ext?.tavern_helper ?? rawInput.tavern_helper ?? rawInput;

  let rawList: any[] = [];

  if (Array.isArray(candidate)) {
    // Check if it's tuple-entries format: [["scripts", [...]], ["variables", ...]]
    const scriptsTuple = candidate.find(
      (item) => Array.isArray(item) && item[0] === 'scripts' && Array.isArray(item[1])
    );
    if (scriptsTuple) {
      rawList = scriptsTuple[1];
    } else if (candidate.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      rawList = candidate;
    }
  } else if (candidate && typeof candidate === 'object') {
    if (Array.isArray(candidate.scripts)) {
      rawList = candidate.scripts;
    } else if (typeof candidate.content === 'string') {
      rawList = [candidate];
    }
  }

  const results: ParsedTavernScript[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    // Skip folder containers unless they contain nested scripts
    if (item.type === 'folder' && Array.isArray(item.scripts)) {
      results.push(...extractTavernHelperScripts({ scripts: item.scripts }));
      continue;
    }
    const content = typeof item.content === 'string' ? item.content : '';
    const name = String(item.name || item.scriptName || '未命名脚本').trim();
    if (!content.trim() && !name) continue;

    const btnCfg = item.button && typeof item.button === 'object' ? item.button : {};
    const buttons: ScriptButtonItem[] = Array.isArray(btnCfg.buttons)
      ? btnCfg.buttons
          .filter((b: any) => b && typeof b.name === 'string')
          .map((b: any) => ({ name: String(b.name), visible: b.visible !== false }))
      : [];

    results.push({
      externalId: String(item.id || ''),
      name,
      info: typeof item.info === 'string' ? item.info : '',
      content,
      enabled: item.enabled !== false,
      buttonsEnabled: Boolean(btnCfg.enabled && buttons.length > 0),
      buttons,
      data: item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {},
    });
  }

  return results;
}

/**
 * Non-blocking native feature overlap detector for imported scripts.
 */
export function detectNativeOverlapHint(name: string, content: string): string | null {
  const nameLower = name.trim().toLowerCase();
  const hay = `${name}\n${content}`.toLowerCase();
  // Only flag actual MVU engine loader scripts (e.g. MagVarUpdate bundle / var_update / MVUbeta),
  // NOT consumer scripts like 主题控制器 or 手机 that merely listen to MVU events!
  if (
    hay.includes('magvarupdate') ||
    /^(?:var_update|mvu(?:beta|_?engine)?)$/i.test(nameLower)
  ) {
    return '平台已原生内置 MVU 变量引擎，可按需关闭此脚本以减少外部依赖（不强制关闭）。';
  }
  if (nameLower.includes('预设内置正则') || (hay.includes('regex_scripts') && content.length < 30_000)) {
    return '平台已支持角色卡与预设内置正则自动提取，建议核对是否与正则模块功能重复。';
  }
  if (hay.includes('表格总结') || hay.includes('记忆增强') || hay.includes('memory_summary')) {
    return '平台已内置双轨记忆中心，可按需选择保留此脚本或改用原生记忆引擎。';
  }
  return null;
}

/**
 * Zero-token static detector for scripts that can be cleanly migrated into either
 * a native Status Template or a sandboxed AetherSDK Plugin.
 */
export function detectMigrationCandidate(
  name: string,
  content: string
): { target: 'status_template' | 'plugin'; reason: string } | null {
  const hay = `${name}\n${content}`.toLowerCase();
  // Pure MVU engine bundles are already built-in natively; no migration needed
  if (hay.includes('magvarupdate') || /^var_update$/i.test(name.trim()) || /^mvubeta$/i.test(name.trim())) {
    return null;
  }
  // Preset master controller scripts (like 🦊玄狐・狐神撫) manage preset toggles directly via TavernHelper bridge; do not suggest migrating them into status templates
  if (/\b(?:updatePresetWith|replacePreset|setPreset)\s*\(/.test(content) || content.length > 500_000) {
    return null;
  }
  // Status / body tracker / phone / attribute monitor scripts -> native status template
  if (
    /小手机|身体状态|状态追踪|状态栏|属性面板|好感面板|body_record|status_bar|statuspanel|tracker/.test(hay) &&
    !hay.includes('预设内置正则')
  ) {
    return {
      target: 'status_template',
      reason: '检测到该脚本用于状态追踪或面板展示，建议一键迁移为 AetherRP 原生状态模板（支持独立副手分析与自动绑定原作用域）。',
    };
  }
  // Scripts injecting UI into SillyTavern DOM / floating toolbar / desktop pet -> AetherSDK plugin
  if (
    /document\.body\.appendchild|parent\.document|window\.parent\.document|injectscript|floating|toolbar|桌宠|桌面宠物|悬浮|工具栏|快捷栏|按钮栏|\$\(['"]#(chat|sheld|top-settings|send_form)/.test(
      hay
    )
  ) {
    return {
      target: 'plugin',
      reason: '检测到该脚本依赖父页面 DOM 注入或悬浮工具栏，在沙箱中受限，建议一键迁移为标准 AetherSDK 扩展插件（继承原作用域绑定）。',
    };
  }
  return null;
}

export function mapScriptRow(
  row: any,
  nameLookup?: { chars: Map<string, string>; presets: Map<string, string> }
): ScriptItem {
  const scope = (row.scope || 'global') as ScriptScope;
  let targetName: string | undefined;
  if (row.target_id && nameLookup) {
    targetName =
      scope === 'character'
        ? nameLookup.chars.get(row.target_id)
        : scope === 'preset'
        ? nameLookup.presets.get(row.target_id)
        : undefined;
  }
  const content = String(row.content || '');
  const name = String(row.name || '');

  return {
    id: row.id,
    externalId: row.external_id || '',
    name,
    info: row.info || '',
    content,
    enabled: Boolean(row.enabled),
    scope,
    targetId: row.target_id || null,
    targetName,
    legacyInfo: row.legacy_info ? JSON.parse(row.legacy_info) : null,
    source: row.source || 'manual',
    buttonsEnabled: Boolean(row.buttons_enabled),
    buttons: safeJsonParse(row.buttons, []),
    data: safeJsonParse(row.data, {}),
    nativeOverlapHint: detectNativeOverlapHint(name, content),
    migrationCandidate: detectMigrationCandidate(name, content),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJsonParse<T>(raw: any, fallback: T): T {
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function upsertScopedEmbeddedScripts(params: {
  scope: 'character' | 'preset';
  targetId: string;
  source: 'card_embedded' | 'preset_embedded';
  parsed: ParsedTavernScript[];
}): { added: number; updated: number } {
  const { scope, targetId, source, parsed } = params;
  const now = new Date().toISOString();
  let added = 0;
  let updated = 0;

  for (const s of parsed) {
    // Dedup by external_id if present, otherwise by (scope, target_id, name)
    const existing = s.externalId
      ? (db
          .prepare('SELECT id, enabled FROM scripts WHERE scope = ? AND target_id = ? AND external_id = ?')
          .get(scope, targetId, s.externalId) as { id: string; enabled: number } | undefined)
      : (db
          .prepare('SELECT id, enabled FROM scripts WHERE scope = ? AND target_id = ? AND name = ?')
          .get(scope, targetId, s.name) as { id: string; enabled: number } | undefined);

    if (existing) {
      // Preserve user's enabled toggle on rescan; update script code & metadata
      db.prepare(
        `UPDATE scripts SET name = ?, info = ?, content = ?, buttons_enabled = ?, buttons = ?, data = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        s.name,
        s.info,
        s.content,
        s.buttonsEnabled ? 1 : 0,
        JSON.stringify(s.buttons),
        JSON.stringify(s.data),
        now,
        existing.id
      );
      updated += 1;
    } else {
      db.prepare(
        `INSERT INTO scripts (
          id, external_id, name, info, content, enabled, scope, target_id, source,
          buttons_enabled, buttons, data, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        s.externalId,
        s.name,
        s.info,
        s.content,
        s.enabled ? 1 : 0,
        scope,
        targetId,
        source,
        s.buttonsEnabled ? 1 : 0,
        JSON.stringify(s.buttons),
        JSON.stringify(s.data),
        now,
        now
      );
      added += 1;
    }
  }

  return { added, updated };
}

export function syncEmbeddedScriptsForCharacter(characterId: string, rawCardJson: string | null): { added: number; updated: number } {
  if (!rawCardJson) return { added: 0, updated: 0 };
  try {
    const raw = JSON.parse(rawCardJson);
    const parsed = extractTavernHelperScripts(raw);
    if (parsed.length === 0) return { added: 0, updated: 0 };
    return upsertScopedEmbeddedScripts({
      scope: 'character',
      targetId: characterId,
      source: 'card_embedded',
      parsed,
    });
  } catch {
    return { added: 0, updated: 0 };
  }
}

export function syncEmbeddedScriptsForPreset(presetId: string, rawPresetJson: string | null): { added: number; updated: number } {
  if (!rawPresetJson) return { added: 0, updated: 0 };
  try {
    const raw = JSON.parse(rawPresetJson);
    const parsed = extractTavernHelperScripts(raw);
    if (parsed.length === 0) return { added: 0, updated: 0 };
    return upsertScopedEmbeddedScripts({
      scope: 'preset',
      targetId: presetId,
      source: 'preset_embedded',
      parsed,
    });
  } catch {
    return { added: 0, updated: 0 };
  }
}

export function rescanAllEmbeddedScripts(): { scannedCharacters: number; scannedPresets: number; added: number; updated: number } {
  let added = 0;
  let updated = 0;
  const chars = db.prepare('SELECT id, raw_card_json FROM characters WHERE raw_card_json IS NOT NULL').all() as Array<{
    id: string;
    raw_card_json: string;
  }>;
  for (const c of chars) {
    const r = syncEmbeddedScriptsForCharacter(c.id, c.raw_card_json);
    added += r.added;
    updated += r.updated;
  }

  const presets = db.prepare('SELECT id, raw_preset_json FROM presets WHERE raw_preset_json IS NOT NULL').all() as Array<{
    id: string;
    raw_preset_json: string;
  }>;
  for (const p of presets) {
    const r = syncEmbeddedScriptsForPreset(p.id, p.raw_preset_json);
    added += r.added;
    updated += r.updated;
  }

  return { scannedCharacters: chars.length, scannedPresets: presets.length, added, updated };
}
