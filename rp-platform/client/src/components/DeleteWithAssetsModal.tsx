import React, { useEffect, useState } from 'react';
import { Trash2, X, AlertTriangle, BookOpen, Code2, Activity, Puzzle, Scissors } from 'lucide-react';

export interface LinkedAssetsData {
  lorebooks?: Array<{ id: string; name: string; entryCount: number; sharedWithOtherCount: number }>;
  regexRules?: Array<{ id: string; name: string }>;
  scripts?: Array<{ id: string; name: string }>;
  statusTemplates?: Array<{ id: string; name: string }>;
  plugins?: Array<{ id: string; name: string; icon?: string }>;
  chatCount?: number;
  usedByCharacters?: string[];
  usedByPersonas?: string[];
}

export interface SelectiveDeletePayload {
  selective: true;
  deleteLorebookIds: string[];
  deleteRegexIds: string[];
  deleteScriptIds: string[];
  deleteStatusTemplateIds: string[];
  deletePluginIds: string[];
}

interface Props {
  entityLabel: '角色卡' | '预设' | '世界书';
  entityName: string;
  assets: LinkedAssetsData;
  deleting?: boolean;
  onCancel: () => void;
  onConfirm: (payload: SelectiveDeletePayload) => void;
}

export const DeleteWithAssetsModal: React.FC<Props> = ({
  entityLabel,
  entityName,
  assets,
  deleting = false,
  onCancel,
  onConfirm,
}) => {
  // Default: check exclusive lorebooks (not shared with others), and check all scoped regex/scripts/templates/plugins
  const [lbIds, setLbIds] = useState<string[]>([]);
  const [regexIds, setRegexIds] = useState<string[]>([]);
  const [scriptIds, setScriptIds] = useState<string[]>([]);
  const [tplIds, setTplIds] = useState<string[]>([]);
  const [pluginIds, setPluginIds] = useState<string[]>([]);

  useEffect(() => {
    setLbIds((assets.lorebooks || []).filter((l) => l.sharedWithOtherCount === 0).map((l) => l.id));
    setRegexIds((assets.regexRules || []).map((r) => r.id));
    setScriptIds((assets.scripts || []).map((s) => s.id));
    setTplIds((assets.statusTemplates || []).map((t) => t.id));
    setPluginIds((assets.plugins || []).map((p) => p.id));
  }, [assets]);

  const toggle = (list: string[], setList: React.Dispatch<React.SetStateAction<string[]>>, id: string) => {
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const totalAssets =
    (assets.lorebooks?.length || 0) +
    (assets.regexRules?.length || 0) +
    (assets.scripts?.length || 0) +
    (assets.statusTemplates?.length || 0) +
    (assets.plugins?.length || 0);

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
            <Trash2 className="w-4 h-4" />
            删除{entityLabel}确认
          </div>
          <button onClick={onCancel} className="p-1 text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/30 text-rose-200 leading-relaxed">
            确定要删除{entityLabel} <strong className="text-white">「{entityName}」</strong> 吗？
            {typeof assets.chatCount === 'number' && assets.chatCount > 0 && (
              <div className="mt-1 text-rose-300/90">
                注意：该角色卡名下的 <strong>{assets.chatCount}</strong> 个对话记录也会一并移除。
              </div>
            )}
            {assets.usedByCharacters && assets.usedByCharacters.length > 0 && (
              <div className="mt-1 text-amber-300">
                该世界书当前被角色卡使用：{assets.usedByCharacters.join('、')}（删除后将自动解绑）。
              </div>
            )}
            {assets.usedByPersonas && assets.usedByPersonas.length > 0 && (
              <div className="mt-1 text-amber-300">
                该世界书当前被人设使用：{assets.usedByPersonas.join('、')}（删除后将自动解绑）。
              </div>
            )}
          </div>

          {totalAssets > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300 font-medium">
                  检测到 {totalAssets} 项关联资源（勾选表示一并删除；未勾选则保留为「遗留资源」，自动禁用并记录原来源与删除时间）：
                </span>
              </div>

              {/* Lorebooks */}
              {assets.lorebooks && assets.lorebooks.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-violet-300">
                    <span className="flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5" /> 绑定的世界书 ({assets.lorebooks.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setLbIds(lbIds.length === assets.lorebooks!.length ? [] : assets.lorebooks!.map((l) => l.id))
                      }
                      className="text-zinc-400 hover:text-zinc-200 font-normal"
                    >
                      {lbIds.length === assets.lorebooks.length ? '全不选' : '全选'}
                    </button>
                  </div>
                  {assets.lorebooks.map((lb) => (
                    <label
                      key={lb.id}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-zinc-900 cursor-pointer text-zinc-200"
                    >
                      <input
                        type="checkbox"
                        checked={lbIds.includes(lb.id)}
                        onChange={() => toggle(lbIds, setLbIds, lb.id)}
                        className="accent-rose-500"
                      />
                      <span className="flex-1 truncate">{lb.name}</span>
                      <span className="text-[10px] text-zinc-500">{lb.entryCount} 条</span>
                      {lb.sharedWithOtherCount > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          <AlertTriangle className="w-2.5 h-2.5" /> 另有 {lb.sharedWithOtherCount} 处共用
                        </span>
                      )}
                    </label>
                  ))}
                </div>
              )}

              {/* Regex Rules */}
              {assets.regexRules && assets.regexRules.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-300">
                    <span className="flex items-center gap-1.5">
                      <Scissors className="w-3.5 h-3.5" /> 绑定的正则规则 ({assets.regexRules.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRegexIds(
                          regexIds.length === assets.regexRules!.length ? [] : assets.regexRules!.map((r) => r.id)
                        )
                      }
                      className="text-zinc-400 hover:text-zinc-200 font-normal"
                    >
                      {regexIds.length === assets.regexRules.length ? '全不选' : '全选'}
                    </button>
                  </div>
                  <div className="max-h-32 overflow-y-auto space-y-1">
                    {assets.regexRules.map((r) => (
                      <label
                        key={r.id}
                        className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-900 cursor-pointer text-zinc-300"
                      >
                        <input
                          type="checkbox"
                          checked={regexIds.includes(r.id)}
                          onChange={() => toggle(regexIds, setRegexIds, r.id)}
                          className="accent-rose-500"
                        />
                        <span className="truncate">{r.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Scripts */}
              {assets.scripts && assets.scripts.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-amber-300">
                    <span className="flex items-center gap-1.5">
                      <Code2 className="w-3.5 h-3.5" /> 绑定的脚本 ({assets.scripts.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setScriptIds(
                          scriptIds.length === assets.scripts!.length ? [] : assets.scripts!.map((s) => s.id)
                        )
                      }
                      className="text-zinc-400 hover:text-zinc-200 font-normal"
                    >
                      {scriptIds.length === assets.scripts.length ? '全不选' : '全选'}
                    </button>
                  </div>
                  {assets.scripts.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-900 cursor-pointer text-zinc-300"
                    >
                      <input
                        type="checkbox"
                        checked={scriptIds.includes(s.id)}
                        onChange={() => toggle(scriptIds, setScriptIds, s.id)}
                        className="accent-rose-500"
                      />
                      <span className="truncate">{s.name}</span>
                    </label>
                  ))}
                </div>
              )}

              {/* Status Templates (including migrated ones) */}
              {assets.statusTemplates && assets.statusTemplates.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-sky-300">
                    <span className="flex items-center gap-1.5">
                      <Activity className="w-3.5 h-3.5" /> 关联的状态栏模板（含脚本迁移）({assets.statusTemplates.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setTplIds(
                          tplIds.length === assets.statusTemplates!.length
                            ? []
                            : assets.statusTemplates!.map((t) => t.id)
                        )
                      }
                      className="text-zinc-400 hover:text-zinc-200 font-normal"
                    >
                      {tplIds.length === assets.statusTemplates.length ? '全不选' : '全选'}
                    </button>
                  </div>
                  {assets.statusTemplates.map((t) => (
                    <label
                      key={t.id}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-900 cursor-pointer text-zinc-300"
                    >
                      <input
                        type="checkbox"
                        checked={tplIds.includes(t.id)}
                        onChange={() => toggle(tplIds, setTplIds, t.id)}
                        className="accent-rose-500"
                      />
                      <span className="truncate">{t.name}</span>
                    </label>
                  ))}
                </div>
              )}

              {/* Plugins (including migrated ones) */}
              {assets.plugins && assets.plugins.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-fuchsia-300">
                    <span className="flex items-center gap-1.5">
                      <Puzzle className="w-3.5 h-3.5" /> 关联的扩展插件（含脚本迁移）({assets.plugins.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPluginIds(
                          pluginIds.length === assets.plugins!.length ? [] : assets.plugins!.map((p) => p.id)
                        )
                      }
                      className="text-zinc-400 hover:text-zinc-200 font-normal"
                    >
                      {pluginIds.length === assets.plugins.length ? '全不选' : '全选'}
                    </button>
                  </div>
                  {assets.plugins.map((p) => (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-900 cursor-pointer text-zinc-300"
                    >
                      <input
                        type="checkbox"
                        checked={pluginIds.includes(p.id)}
                        onChange={() => toggle(pluginIds, setPluginIds, p.id)}
                        className="accent-rose-500"
                      />
                      <span className="truncate">
                        {p.icon ? `${p.icon} ` : ''}
                        {p.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="text-zinc-400 py-2">该{entityLabel}没有其他绑定的正则、脚本、状态栏或插件资源。</div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={deleting}
            className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
          >
            取消
          </button>
          <button
            onClick={() =>
              onConfirm({
                selective: true,
                deleteLorebookIds: lbIds,
                deleteRegexIds: regexIds,
                deleteScriptIds: scriptIds,
                deleteStatusTemplateIds: tplIds,
                deletePluginIds: pluginIds,
              })
            }
            disabled={deleting}
            className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs text-white font-medium"
          >
            {deleting ? '删除中...' : '确认删除'}
          </button>
        </div>
      </div>
    </div>
  );
};
