import { Router } from 'express';
import { db, getModelRouterConfig } from '../db/database.js';
import { clearRuntimeLogs, getRuntimeLogs, redactSecrets } from '../services/runtimeLogger.js';

export const logsRouter = Router();

logsRouter.get('/', (req, res) => {
  const category = req.query.category ? String(req.query.category) : 'all';
  const level = req.query.level ? String(req.query.level) : 'all';
  const limit = req.query.limit ? Number(req.query.limit) : 150;
  res.json({
    logs: getRuntimeLogs({ category, level, limit }),
  });
});

logsRouter.get('/report', (_req, res) => {
  const routerCfg = getModelRouterConfig();
  const safeEndpoints = routerCfg.endpoints.map((e) => ({
    id: e.id,
    name: e.name,
    provider: e.provider,
    model: e.model,
    baseUrl: redactSecrets(e.baseUrl),
    hasKey: Boolean(e.apiKey?.trim()),
  }));

  const stats = {
    characters: (db.prepare('SELECT COUNT(*) as c FROM characters').get() as any)?.c || 0,
    presets: (db.prepare('SELECT COUNT(*) as c FROM presets').get() as any)?.c || 0,
    lorebooks: (db.prepare('SELECT COUNT(*) as c FROM lorebooks').get() as any)?.c || 0,
    enabledScripts: (db.prepare('SELECT COUNT(*) as c FROM scripts WHERE enabled = 1').get() as any)?.c || 0,
  };

  const recent = getRuntimeLogs({ limit: 40 }).reverse();
  const lines: string[] = [
    '=== AetherRP 脱敏运行诊断报告 ===',
    `生成时间: ${new Date().toLocaleString()}`,
    `Node 版本: ${process.version} (${process.platform})`,
    `数据统计: 角色卡=${stats.characters}, 预设=${stats.presets}, 世界书=${stats.lorebooks}, 启用脚本=${stats.enabledScripts}`,
    `主模型ID: ${routerCfg.mainEndpointId || '(未设置)'} | 副手模型ID: ${routerCfg.assistantEndpointId || '(跟随主模型)'}`,
    '接口列表（已自动脱敏）:',
    ...safeEndpoints.map(
      (e) => `  - [${e.provider}] ${e.name} | model=${e.model} | url=${e.baseUrl} | key=${e.hasKey ? '已配置' : '未配置'}`
    ),
    '',
    `=== 最近 ${recent.length} 条运行日志 ===`,
    ...recent.map((l) => {
      const base = `[${l.timestamp}] [${l.level.toUpperCase()}] [${l.category}] ${l.title} — ${l.summary}`;
      return l.errorDetail ? `${base}\n    错误详情: ${l.errorDetail}` : base;
    }),
  ];

  res.json({ report: lines.join('\n') });
});

logsRouter.delete('/', (_req, res) => {
  clearRuntimeLogs();
  res.json({ ok: true });
});
