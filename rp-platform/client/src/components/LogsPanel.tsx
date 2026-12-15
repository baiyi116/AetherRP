import React, { useCallback, useEffect, useState } from 'react';
import {
  Terminal,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  AlertTriangle,
  Info,
  ChevronDown,
  ChevronRight,
} from 'lucide-react';
import { api, type RuntimeLogItem } from '../api';

const CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'llm', label: '模型调用' },
  { id: 'mvu', label: 'MVU 变量' },
  { id: 'status', label: '状态栏' },
  { id: 'memory', label: '记忆' },
  { id: 'system', label: '系统' },
];

export const LogsPanel: React.FC = () => {
  const [logs, setLogs] = useState<RuntimeLogItem[]>([]);
  const [category, setCategory] = useState('all');
  const [level, setLevel] = useState<'all' | 'error' | 'warn'>('all');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [loading, setLoading] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [copiedReport, setCopiedReport] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getRuntimeLogs({ category, level, limit: 200 });
      setLogs(res.logs || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [category, level]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  useEffect(() => {
    if (!autoRefresh) return;
    const t = window.setInterval(loadLogs, 3000);
    return () => window.clearInterval(t);
  }, [autoRefresh, loadLogs]);

  const handleCopyReport = async () => {
    try {
      const { report } = await api.getDiagnosticReport();
      await navigator.clipboard.writeText(report);
      setCopiedReport(true);
      setTimeout(() => setCopiedReport(false), 2500);
    } catch {
      // fallback
    }
  };

  const handleClear = async () => {
    await api.clearRuntimeLogs();
    setLogs([]);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="h-full flex flex-col bg-zinc-950 text-zinc-100">
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-300">
            <Terminal className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-100">运行日志 & 诊断中心</h1>
            <p className="text-xs text-zinc-400">
              实时查看模型调用、发包通道、输入输出摘要与 MVU 报错（所有 API Key 已自动脱敏）
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-zinc-400 px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-indigo-500"
            />
            每 3 秒自动刷新
          </label>
          <button
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            onClick={handleCopyReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium transition"
            title="复制最近 40 条日志与脱敏接口配置，方便求助或排查"
          >
            {copiedReport ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedReport ? '已复制脱敏诊断报告' : '复制脱敏诊断报告'}
          </button>
          <button
            onClick={handleClear}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 hover:border-rose-500/40 text-xs text-zinc-400 hover:text-rose-300 transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清空
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="px-6 py-2.5 border-b border-zinc-800/70 bg-zinc-900/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
              className={`px-2.5 py-1 rounded-lg text-xs transition ${
                category === c.id
                  ? 'bg-indigo-600/30 border border-indigo-500/50 text-indigo-200 font-medium'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5">
          {([
            { id: 'all', label: '全部级别' },
            { id: 'warn', label: '仅警告' },
            { id: 'error', label: '仅报错' },
          ] as const).map((lv) => (
            <button
              key={lv.id}
              onClick={() => setLevel(lv.id)}
              className={`px-2.5 py-1 rounded-lg text-xs transition ${
                level === lv.id
                  ? lv.id === 'error'
                    ? 'bg-rose-600/30 border border-rose-500/50 text-rose-200 font-medium'
                    : lv.id === 'warn'
                    ? 'bg-amber-600/30 border border-amber-500/50 text-amber-200 font-medium'
                    : 'bg-zinc-800 border border-zinc-600 text-zinc-100 font-medium'
                  : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {lv.label}
            </button>
          ))}
        </div>
      </div>

      {/* Log Stream */}
      <div className="flex-1 overflow-y-auto p-5 space-y-2">
        {logs.length === 0 ? (
          <div className="text-center py-16 text-sm text-zinc-500">
            暂无符合条件的运行日志。发送一条对话消息或触发模型调用后，这里会自动记录详情。
          </div>
        ) : (
          logs.map((item) => {
            const expanded = Boolean(expandedIds[item.id]);
            const hasDetail = Boolean(item.inputPreview || item.outputPreview || item.errorDetail);
            const timeStr = new Date(item.timestamp).toLocaleTimeString();
            return (
              <div
                key={item.id}
                className={`rounded-xl border transition-colors ${
                  item.level === 'error'
                    ? 'bg-rose-950/20 border-rose-500/30'
                    : item.level === 'warn'
                    ? 'bg-amber-950/20 border-amber-500/30'
                    : 'bg-zinc-900/60 border-zinc-800/80'
                }`}
              >
                <div
                  onClick={() => hasDetail && toggleExpand(item.id)}
                  className={`px-3.5 py-2.5 flex items-start gap-2.5 ${hasDetail ? 'cursor-pointer hover:bg-zinc-800/30' : ''}`}
                >
                  <div className="mt-0.5 shrink-0">
                    {item.level === 'error' ? (
                      <AlertCircle className="w-4 h-4 text-rose-400" />
                    ) : item.level === 'warn' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Info className="w-4 h-4 text-cyan-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono text-zinc-500">{timeStr}</span>
                      <span className="text-[10px] uppercase px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300 font-mono">
                        {item.category}
                      </span>
                      <span className="text-xs font-medium text-zinc-100">{item.title}</span>
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5 break-all">{item.summary}</div>
                    {item.errorDetail && !expanded && (
                      <div className="text-[11px] text-rose-300 font-mono mt-1 truncate">{item.errorDetail}</div>
                    )}
                  </div>
                  {hasDetail && (
                    <div className="text-zinc-500 shrink-0 mt-0.5">
                      {expanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </div>
                  )}
                </div>

                {expanded && hasDetail && (
                  <div className="px-4 pb-3 pt-1 border-t border-zinc-800/70 space-y-2.5 text-xs">
                    {item.errorDetail && (
                      <div>
                        <div className="text-[11px] font-medium text-rose-300 mb-1">完整报错信息</div>
                        <pre className="p-2.5 rounded-lg bg-zinc-950 border border-rose-500/20 text-rose-200 font-mono text-[11px] whitespace-pre-wrap break-all max-h-48 overflow-y-auto">
                          {item.errorDetail}
                        </pre>
                      </div>
                    )}
                    {item.inputPreview && (
                      <div>
                        <div className="text-[11px] font-medium text-zinc-400 mb-1">输入上下文摘要（尾部消息）</div>
                        <pre className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-300 font-mono text-[11px] whitespace-pre-wrap break-all max-h-56 overflow-y-auto">
                          {item.inputPreview}
                        </pre>
                      </div>
                    )}
                    {item.outputPreview && (
                      <div>
                        <div className="text-[11px] font-medium text-emerald-300 mb-1">模型 / 引擎输出内容</div>
                        <pre className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 font-mono text-[11px] whitespace-pre-wrap break-all max-h-64 overflow-y-auto">
                          {item.outputPreview}
                        </pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
