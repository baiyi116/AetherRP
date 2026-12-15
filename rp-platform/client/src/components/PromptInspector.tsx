import React from 'react';
import { X, Layers, BookOpen, Sparkles, FilterX } from 'lucide-react';
import type { AssembledPromptResult } from '../types';

interface Props {
  data: AssembledPromptResult | null;
  loading: boolean;
  onClose: () => void;
  onRunWithAiCurator?: () => void;
}

export const PromptInspector: React.FC<Props> = ({ data, loading, onClose, onRunWithAiCurator }) => {
  const zoneStyle = (zone: string) => {
    if (zone === 'static_cache') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (zone === 'dynamic_tail') return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  };

  const zoneLabel = (zone: string) => {
    if (zone === 'static_cache') return '静态缓存区 (Static Cache)';
    if (zone === 'dynamic_tail') return '动态注入区 (Dynamic Tail)';
    return '对话历史 (History)';
  };

  const reasonBadge = (t: AssembledPromptResult['triggeredLorebookEntries'][number]) => {
    if (t.reason === 'constant') {
      return { cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30', label: 'L1 常驻' };
    }
    if (t.reason === 'keyword') {
      return {
        cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
        label: `L2 关键词: ${t.matchedKey || ''}`,
      };
    }
    if (t.reason === 'semantic') {
      return {
        cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
        label: `L3 语义 (${t.score ?? ''})`,
      };
    }
    return { cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30', label: 'L4 AI 补全' };
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-indigo-400" />
            <h2 className="text-base font-semibold text-zinc-100">上下文透视窗（Prompt Inspector）</h2>
          </div>
          <div className="flex items-center gap-2">
            {onRunWithAiCurator && (
              <button
                onClick={onRunWithAiCurator}
                disabled={loading}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 disabled:opacity-40"
                title="调用副手模型执行 Layer 4 AI 审校与补全并刷新结果"
              >
                <Sparkles className="w-3.5 h-3.5" /> 实测 L4 AI 审校
              </button>
            )}
            <button onClick={onClose} className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {loading || !data ? (
          <div className="p-10 text-center text-zinc-400">正在组装当前上下文（若启用 L4 AI 审校将调用副手模型）...</div>
        ) : (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Token Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3">
                <div className="text-xs text-zinc-400">总估算 Token</div>
                <div className="text-lg font-bold text-zinc-100 mt-0.5">{data.totalEstimatedTokens.toLocaleString()}</div>
              </div>
              <div className="bg-emerald-950/30 border border-emerald-500/20 rounded-xl p-3">
                <div className="text-xs text-emerald-300/80">静态缓存区</div>
                <div className="text-lg font-bold text-emerald-300 mt-0.5">{data.staticTokens.toLocaleString()}</div>
              </div>
              <div className="bg-sky-950/30 border border-sky-500/20 rounded-xl p-3">
                <div className="text-xs text-sky-300/80">对话历史</div>
                <div className="text-lg font-bold text-sky-300 mt-0.5">{data.historyTokens.toLocaleString()}</div>
              </div>
              <div className="bg-amber-950/30 border border-amber-500/20 rounded-xl p-3">
                <div className="text-xs text-amber-300/80">动态注入区</div>
                <div className="text-lg font-bold text-amber-300 mt-0.5">{data.dynamicTokens.toLocaleString()}</div>
              </div>
            </div>

            {/* 4-Layer Lorebook Trigger Summary */}
            {(data.triggeredLorebookEntries.length > 0 ||
              (data.curatorDroppedEntries && data.curatorDroppedEntries.length > 0) ||
              data.curatorNote) && (
              <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                  <BookOpen className="w-4 h-4 text-violet-400" />
                  四层世界书触发结果（最终命中 {data.triggeredLorebookEntries.length} 条）
                </div>
                <div className="flex flex-wrap gap-2">
                  {data.triggeredLorebookEntries.map((t, idx) => {
                    const badge = reasonBadge(t);
                    return (
                      <span
                        key={`${t.uid}-${idx}`}
                        className={`text-xs px-2.5 py-1 rounded-full border ${badge.cls}`}
                      >
                        {t.lorebookName} / {t.title} ({badge.label})
                      </span>
                    );
                  })}
                </div>

                {data.curatorDroppedEntries && data.curatorDroppedEntries.length > 0 && (
                  <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] text-rose-300">
                      <FilterX className="w-3.5 h-3.5" />
                      已被 L4 AI 审校剔除的误触发条目（{data.curatorDroppedEntries.length} 条）：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {data.curatorDroppedEntries.map((d, idx) => (
                        <span
                          key={`${d.uid}-${idx}`}
                          className="text-[11px] px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-300/80 border border-rose-500/20 line-through"
                        >
                          {d.lorebookName} / {d.title}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {data.curatorNote && (
                  <div className="text-[11px] text-amber-200/90 bg-amber-950/30 border border-amber-500/20 rounded-lg px-2.5 py-1.5">
                    L4 AI 审校说明：{data.curatorNote}
                  </div>
                )}
              </div>
            )}

            {/* Message Blocks */}
            <div className="space-y-3">
              {data.messages.map((m, idx) => (
                <div key={idx} className="bg-zinc-950 border border-zinc-800 rounded-xl overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-zinc-900/70 border-b border-zinc-800/80 text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-zinc-500">#{idx + 1}</span>
                      <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-200 font-medium uppercase">
                        {m.role}
                      </span>
                      <span className="text-zinc-300">{m.source}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[11px] ${zoneStyle(m.zone)}`}>
                        {zoneLabel(m.zone)}
                      </span>
                      <span className="text-zinc-400 font-mono">~{m.estimatedTokens} tok</span>
                    </div>
                  </div>
                  <pre className="p-3.5 text-xs text-zinc-300 whitespace-pre-wrap break-words font-sans leading-relaxed max-h-60 overflow-y-auto">
                    {m.content}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
