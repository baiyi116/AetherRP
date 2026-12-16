import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import {
  AVATARS_DIR,
  DATA_DIR,
  db,
  getModelRouterConfig,
  getPhase2Config,
  replaceDatabaseFileAndReopen,
  saveModelRouterConfig,
  savePhase2Config,
} from '../db/database.js';
import { fetchAvailableModels, testEndpointConnection } from '../services/llmClient.js';
import { detectFeatureConflicts } from '../services/conflictDetector.js';
import {
  getCustomPromptOverrides,
  listPromptSpecsWithOverrides,
  saveCustomPromptOverrides,
} from '../services/promptRegistry.js';
import { buildDirectoryZipBuffer, parseZipBuffer } from '../services/zipBackup.js';
import { mapPresetRow } from './presets.js';
import { mapRegexRow } from './regex.js';
import { mapScriptRow } from '../services/scriptEngine.js';
import { DEFAULT_TRANSPORT_CONFIG, type TransportPipelineConfig } from '../services/transportAdapter.js';
import type { ModelEndpoint, ModelRouterConfig, Phase2Config } from '../types/models.js';

export interface UiThemeProfile {
  id: string;
  name: string;
  isBuiltin?: boolean;
  colorScheme: 'dark' | 'light';
  chatBg: string;
  aiBubbleBg: string;
  userBubbleBg: string;
  textColor: string;
  accentColor: string;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  chatMaxWidth: number;
  layoutMode: 'bubble' | 'novel';
  bgImageDataUrl: string;
  bgOpacity: number;
  bgBlur: number;
  customCss: string;
  desktopCustomCss?: string;
  mobileCustomCss?: string;
  characterBgMap?: Record<string, string>;
}

export interface UiThemeConfig {
  activeThemeId: string;
  deviceLayoutMode?: 'auto' | 'desktop' | 'mobile';
  themes: UiThemeProfile[];
}

const DEFAULT_UI_THEME_CONFIG: UiThemeConfig = {
  activeThemeId: 'builtin-midnight',
  deviceLayoutMode: 'auto',
  themes: [
    {
      id: 'builtin-midnight',
      name: '暗夜靛蓝（默认）',
      isBuiltin: true,
      colorScheme: 'dark',
      chatBg: '#09090b',
      aiBubbleBg: 'rgba(24, 24, 27, 0.88)',
      userBubbleBg: 'rgba(79, 70, 229, 0.22)',
      textColor: '#e4e4e7',
      accentColor: '#6366f1',
      fontFamily: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: 14,
      lineHeight: 1.75,
      chatMaxWidth: 896,
      layoutMode: 'bubble',
      bgImageDataUrl: '',
      bgOpacity: 0.28,
      bgBlur: 2,
      customCss: '',
      characterBgMap: {},
    },
    {
      id: 'builtin-novel-warm',
      name: '暖夜书页（小说流）',
      isBuiltin: true,
      colorScheme: 'dark',
      chatBg: '#161311',
      aiBubbleBg: 'rgba(32, 27, 23, 0.72)',
      userBubbleBg: 'rgba(180, 120, 70, 0.16)',
      textColor: '#ebe0d0',
      accentColor: '#d97706',
      fontFamily: '"Songti SC", "Noto Serif SC", "SimSun", Georgia, serif',
      fontSize: 16,
      lineHeight: 1.95,
      chatMaxWidth: 820,
      layoutMode: 'novel',
      bgImageDataUrl: '',
      bgOpacity: 0.25,
      bgBlur: 3,
      customCss: '',
      characterBgMap: {},
    },
    {
      id: 'builtin-forest',
      name: '深林柔光（护眼）',
      isBuiltin: true,
      colorScheme: 'dark',
      chatBg: '#0c1412',
      aiBubbleBg: 'rgba(18, 30, 26, 0.85)',
      userBubbleBg: 'rgba(16, 185, 129, 0.16)',
      textColor: '#d8ebe3',
      accentColor: '#10b981',
      fontFamily: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: 15,
      lineHeight: 1.85,
      chatMaxWidth: 880,
      layoutMode: 'bubble',
      bgImageDataUrl: '',
      bgOpacity: 0.25,
      bgBlur: 2,
      customCss: '',
      characterBgMap: {},
    },
    {
      id: 'builtin-amoled',
      name: '极简纯黑（AMOLED）',
      isBuiltin: true,
      colorScheme: 'dark',
      chatBg: '#000000',
      aiBubbleBg: 'rgba(14, 14, 16, 0.92)',
      userBubbleBg: 'rgba(99, 102, 241, 0.18)',
      textColor: '#e5e5e5',
      accentColor: '#818cf8',
      fontFamily: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
      fontSize: 14,
      lineHeight: 1.75,
      chatMaxWidth: 920,
      layoutMode: 'bubble',
      bgImageDataUrl: '',
      bgOpacity: 0.2,
      bgBlur: 0,
      customCss: '',
      characterBgMap: {},
    },
  ],
};

export interface QuickReplyItem {
  id: string;
  label: string;
  content: string;
}

const DEFAULT_QUICK_REPLIES: QuickReplyItem[] = [
  { id: 'qr_1', label: '继续推进剧情', content: '（继续推进当前剧情，自然展开后续互动）' },
  { id: 'qr_2', label: '细节描写', content: '（放慢节奏，细致刻画当前环境氛围与角色微表情）' },
  { id: 'qr_3', label: '推进到下一幕', content: '（自然过渡到下一个时间点或场景）' },
];

export const configRouter = Router();

configRouter.get('/quick-replies', (_req, res) => {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('quick_replies') as { value: string } | undefined;
  if (!row) {
    res.json(DEFAULT_QUICK_REPLIES);
    return;
  }
  res.json(JSON.parse(row.value));
});

configRouter.put('/quick-replies', (req, res) => {
  const list = req.body;
  if (!Array.isArray(list)) {
    res.status(400).json({ error: '无效的快捷指令列表' });
    return;
  }
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run('quick_replies', JSON.stringify(list));
  res.json(list);
});

configRouter.get('/themes', (_req, res) => {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('ui_themes') as { value: string } | undefined;
  if (!row) {
    res.json(DEFAULT_UI_THEME_CONFIG);
    return;
  }
  try {
    const parsed = JSON.parse(row.value) as UiThemeConfig;
    if (!parsed || !Array.isArray(parsed.themes) || parsed.themes.length === 0) {
      res.json(DEFAULT_UI_THEME_CONFIG);
      return;
    }
    res.json(parsed);
  } catch {
    res.json(DEFAULT_UI_THEME_CONFIG);
  }
});

configRouter.put('/themes', (req, res) => {
  const body = req.body as UiThemeConfig;
  if (!body || !Array.isArray(body.themes) || body.themes.length === 0) {
    res.status(400).json({ error: '无效的主题配置' });
    return;
  }
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run('ui_themes', JSON.stringify(body));
  res.json(body);
});

configRouter.get('/transport', (_req, res) => {
  const row = db.prepare('SELECT value FROM app_config WHERE key = ?').get('transport_config') as
    | { value: string }
    | undefined;
  if (!row) {
    res.json(DEFAULT_TRANSPORT_CONFIG);
    return;
  }
  try {
    res.json({ ...DEFAULT_TRANSPORT_CONFIG, ...JSON.parse(row.value || '{}') });
  } catch {
    res.json(DEFAULT_TRANSPORT_CONFIG);
  }
});

configRouter.put('/transport', (req, res) => {
  const body = (req.body || {}) as Partial<TransportPipelineConfig>;
  const merged: TransportPipelineConfig = {
    mergeConsecutiveRoles: body.mergeConsecutiveRoles !== false,
    stripClewdDirectives: body.stripClewdDirectives !== false,
    squashSeparator: typeof body.squashSeparator === 'string' ? body.squashSeparator : '\n\n',
    toolBufferForceChoice: body.toolBufferForceChoice !== false,
    extraRequestJson: typeof body.extraRequestJson === 'string' ? body.extraRequestJson : '',
  };
  db.prepare('INSERT OR REPLACE INTO app_config (key, value) VALUES (?, ?)').run('transport_config', JSON.stringify(merged));
  res.json(merged);
});

configRouter.get('/model-router', (_req, res) => {
  res.json(getModelRouterConfig());
});

configRouter.put('/model-router', (req, res) => {
  const body = req.body as ModelRouterConfig;
  if (!body || !Array.isArray(body.endpoints)) {
    res.status(400).json({ error: '无效的模型路由配置' });
    return;
  }
  saveModelRouterConfig(body);
  res.json(body);
});

configRouter.get('/phase2', (_req, res) => {
  res.json(getPhase2Config());
});

configRouter.put('/phase2', (req, res) => {
  const body = req.body as Phase2Config;
  if (!body || !body.lorebook) {
    res.status(400).json({ error: '无效的引擎配置' });
    return;
  }
  savePhase2Config(body);
  res.json(getPhase2Config());
});

configRouter.post('/detect-conflicts', (req, res) => {
  const { presetId, characterId } = req.body || {};
  let presetRow = presetId ? db.prepare('SELECT * FROM presets WHERE id = ?').get(presetId) : null;
  if (!presetRow) {
    presetRow = db.prepare('SELECT * FROM presets ORDER BY is_active DESC, updated_at DESC LIMIT 1').get();
  }
  const preset = presetRow ? mapPresetRow(presetRow) : null;
  const allRegex = db.prepare('SELECT * FROM regex_rules').all().map(mapRegexRow);
  const effectiveRegex = allRegex.filter(
    (r) =>
      r.scope === 'global' ||
      (preset && r.scope === 'preset' && r.targetId === preset.id) ||
      (characterId && r.scope === 'character' && r.targetId === characterId)
  );
  const allScripts = db.prepare('SELECT * FROM scripts WHERE enabled = 1').all().map((r) => mapScriptRow(r));
  const effectiveScripts = allScripts.filter(
    (s) =>
      s.scope === 'global' ||
      (preset && s.scope === 'preset' && s.targetId === preset.id) ||
      (characterId && s.scope === 'character' && s.targetId === characterId)
  );
  const warnings = detectFeatureConflicts({
    preset,
    regexRules: effectiveRegex,
    scripts: effectiveScripts,
    phase2Config: getPhase2Config(),
  });
  res.json({ warnings });
});

configRouter.post('/fetch-models', async (req, res) => {
  try {
    const ep = req.body as Pick<ModelEndpoint, 'provider' | 'baseUrl' | 'apiKey' | 'extraHeaders'>;
    const models = await fetchAvailableModels(ep);
    res.json({ models });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '获取可用模型列表失败' });
  }
});

configRouter.post('/test-endpoint', async (req, res) => {
  try {
    const ep = req.body as ModelEndpoint;
    if (!ep?.model?.trim()) {
      res.status(400).json({ error: '请先填写或选择一个模型名称' });
      return;
    }
    const result = await testEndpointConnection(ep);
    res.json(result);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '连接测试失败' });
  }
});

// ==================== BUILT-IN AI PROMPT STUDIO ====================
configRouter.get('/prompts', (_req, res) => {
  res.json({ prompts: listPromptSpecsWithOverrides() });
});

configRouter.put('/prompts', (req, res) => {
  const incoming = req.body?.overrides && typeof req.body.overrides === 'object' ? req.body.overrides : req.body || {};
  const merged = { ...getCustomPromptOverrides(), ...incoming };
  // Allow clearing a key back to default by passing empty string
  for (const [k, v] of Object.entries(incoming)) {
    if (typeof v === 'string' && !v.trim()) delete merged[k];
  }
  saveCustomPromptOverrides(merged);
  res.json({ ok: true, prompts: listPromptSpecsWithOverrides() });
});

configRouter.post('/prompts/reset', (req, res) => {
  const key = req.body?.key ? String(req.body.key) : null;
  if (key) {
    const cur = getCustomPromptOverrides();
    delete cur[key];
    saveCustomPromptOverrides(cur);
  } else {
    saveCustomPromptOverrides({});
  }
  res.json({ ok: true, prompts: listPromptSpecsWithOverrides() });
});

configRouter.get('/prompts/export', (_req, res) => {
  const pkg = {
    schema: 'aetherrp-prompts-v1',
    exportedAt: new Date().toISOString(),
    overrides: getCustomPromptOverrides(),
  };
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="AetherRP-custom-prompts.json"');
  res.send(JSON.stringify(pkg, null, 2));
});

configRouter.post('/prompts/import', (req, res) => {
  const incoming = req.body?.overrides && typeof req.body.overrides === 'object' ? req.body.overrides : req.body;
  if (!incoming || typeof incoming !== 'object') {
    res.status(400).json({ error: '无效的提示词包 JSON' });
    return;
  }
  saveCustomPromptOverrides(incoming);
  res.json({ ok: true, prompts: listPromptSpecsWithOverrides() });
});

// ==================== FULL USER DATA ZIP BACKUP ====================
configRouter.get('/backup-zip', (_req, res) => {
  try {
    // Flush SQLite WAL so rp.sqlite inside the archive is 100% up-to-date and self-contained
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if busy
    }
    const zipBuf = buildDirectoryZipBuffer(DATA_DIR, 'data');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="AetherRP-backup-${stamp}.zip"`);
    res.send(zipBuf);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || '生成全量数据备份压缩包失败' });
  }
});

const backupUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 200 * 1024 * 1024 } });

configRouter.post('/restore-zip', backupUpload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: '请上传 .zip 格式的备份压缩包' });
      return;
    }
    const entries = parseZipBuffer(req.file.buffer);
    const sqliteEntry = entries.find((e) => {
      const norm = e.name.replace(/^\/+/, '').toLowerCase();
      return norm === 'data/rp.sqlite' || norm === 'rp.sqlite' || norm.endsWith('/rp.sqlite');
    });
    if (!sqliteEntry) {
      res.status(400).json({ error: '压缩包中未找到 rp.sqlite 数据库文件，请确认是 AetherRP 导出的备份包' });
      return;
    }

    // 1. Hot-replace SQLite database (auto-saves rp.sqlite.pre-restore.bak before replacing)
    replaceDatabaseFileAndReopen(sqliteEntry.data);

    // 2. Restore avatar files safely
    fs.mkdirSync(AVATARS_DIR, { recursive: true });
    let restoredAvatarsCount = 0;
    for (const e of entries) {
      const norm = e.name.replace(/^\/+/, '');
      if (/(?:^|\/)avatars\/[^/]+$/i.test(norm)) {
        const safeName = path.basename(norm);
        if (!safeName || safeName === '.' || safeName === '..') continue;
        fs.writeFileSync(path.join(AVATARS_DIR, safeName), e.data);
        restoredAvatarsCount++;
      }
    }

    res.json({
      ok: true,
      restoredAvatarsCount,
      message: `备份恢复成功！已还原数据库与 ${restoredAvatarsCount} 个头像文件（原数据库已自动保留为 data/rp.sqlite.pre-restore.bak）。`,
    });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || '导入备份压缩包失败' });
  }
});
