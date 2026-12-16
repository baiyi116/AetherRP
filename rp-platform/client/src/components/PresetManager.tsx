import React, { useState } from 'react';
import { Upload, CheckCircle2, Save, Trash2, ArrowUp, ArrowDown, Plus, Search, Copy, Download } from 'lucide-react';
import type { Preset, PresetPromptBlock } from '../types';
import { api } from '../api';
import { ConflictBanner } from './ConflictBanner';
import { DeleteWithAssetsModal, type LinkedAssetsData } from './DeleteWithAssetsModal';

interface Props {
  presets: Preset[];
  isMobileLayout?: boolean;
  onRefresh: () => void;
}

export const PresetManager: React.FC<Props> = ({ presets, isMobileLayout = false, onRefresh }) => {
  const [selected, setSelected] = useState<Preset | null>(presets.find((p) => p.isActive) || presets[0] || null);
  const [mobilePage, setMobilePage] = useState<'list' | 'detail'>('list');
  const [onlyEnabled, setOnlyEnabled] = useState(false);
  const [blockSearch, setBlockSearch] = useState('');
  const [visibleBlocks, setVisibleBlocks] = useState(40);
  const [dragging, setDragging] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; assets: LinkedAssetsData } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const savedSnapshot = selected ? presets.find((p) => p.id === selected.id) : null;
  const isDirty = Boolean(selected && savedSnapshot && JSON.stringify(selected) !== JSON.stringify(savedSnapshot));

  const selectPresetSafely = (p: Preset) => {
    if (selected?.id === p.id) {
      if (isMobileLayout) setMobilePage('detail');
      return;
    }
    if (isDirty && !window.confirm('当前预设存在未保存的修改，确定放弃并切换吗？')) return;
    setSelected(p);
    setVisibleBlocks(40);
    if (isMobileLayout) setMobilePage('detail');
  };

  const handleCreateBlank = async () => {
    if (isDirty && !window.confirm('当前预设存在未保存的修改，确定放弃并新建空白预设吗？')) return;
    const created = await api.createPreset({ name: '新空白预设' });
    onRefresh();
    setSelected(created);
    setVisibleBlocks(40);
    setMsg(`已新建空白预设「${created.name}」`);
  };

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      let last: Preset | null = null;
      for (const f of Array.from(files)) {
        last = await api.importPreset(f);
      }
      onRefresh();
      if (last) setSelected(last);
      setMsg(`成功导入 ${files.length} 套 SillyTavern 预设`);
    } catch (e: any) {
      setMsg(`导入失败: ${e.message}`);
    }
  };

  const handleSave = async () => {
    if (!selected) return;
    const updated = await api.updatePreset(selected.id, selected);
    setSelected(updated);
    onRefresh();
    setMsg('预设已保存');
  };

  const handleActivate = async (id: string) => {
    const updated = await api.activatePreset(id);
    setSelected(updated);
    onRefresh();
    setMsg(`已将「${updated.name}」设为默认激活预设`);
  };

  const updateBlock = (idx: number, patch: Partial<PresetPromptBlock>) => {
    if (!selected) return;
    const next = [...selected.prompts];
    next[idx] = { ...next[idx], ...patch };
    setSelected({ ...selected, prompts: next });
  };

  const moveBlock = (idx: number, dir: -1 | 1) => {
    if (!selected) return;
    const target = idx + dir;
    if (target < 0 || target >= selected.prompts.length) return;
    const next = [...selected.prompts];
    [next[idx], next[target]] = [next[target], next[idx]];
    setSelected({ ...selected, prompts: next });
  };

  const handleDuplicate = async (id: string) => {
    const dup = await api.duplicatePreset(id);
    onRefresh();
    setSelected(dup);
    setMsg(`已复制预设「${dup.name}」`);
  };

  const handleExportPreset = (p: Preset) => {
    const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${p.name}.json`;
    a.click();
  };

  const addCustomBlock = () => {
    if (!selected) return;
    const block: PresetPromptBlock = {
      identifier: `custom_${Date.now()}`,
      name: '自定义提示词块',
      role: 'system',
      content: '',
      enabled: true,
      injectionPosition: 0,
      injectionDepth: 0,
      zone: 'static_cache',
    };
    setSelected({ ...selected, prompts: [...selected.prompts, block] });
  };

  return (
    <div className="h-full flex flex-col lg:flex-row bg-zinc-950">
      {(!isMobileLayout || mobilePage === 'list') && (
      <div
        className={
          isMobileLayout
            ? 'flex-1 w-full min-h-0 p-3 flex flex-col gap-3 overflow-y-auto'
            : 'w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-zinc-800 p-4 flex flex-col gap-3 overflow-y-auto'
        }
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">预设编排 (Presets) ({presets.length})</h2>
          <button
            onClick={handleCreateBlank}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 border border-amber-500/40 text-[11px] text-amber-200"
            title="从零新建空白预设"
          >
            <Plus className="w-3 h-3" /> 新建
          </button>
        </div>
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            handleImport(e.dataTransfer.files);
          }}
          className={`flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed rounded-xl cursor-pointer transition-colors ${
            dragging ? 'border-amber-400 bg-amber-950/40' : 'border-zinc-700 hover:border-amber-500 bg-zinc-900/50'
          }`}
        >
          <Upload className="w-5 h-5 text-amber-400" />
          <span className="text-xs text-zinc-200 font-medium">拖拽或点击导入 ST 预设 JSON</span>
          <span className="text-[11px] text-zinc-500">支持标准 SillyTavern OpenAI 预设 JSON</span>
          <input type="file" accept=".json" multiple className="hidden" onChange={(e) => handleImport(e.target.files)} />
        </label>
        {msg && <div className="text-xs px-3 py-2 rounded-lg bg-amber-950/60 border border-amber-500/30 text-amber-200">{msg}</div>}

        <div className="space-y-2 flex-1 overflow-y-auto">
          {presets.map((p) => (
            <div
              key={p.id}
              onClick={() => selectPresetSafely(p)}
              className={`p-3 rounded-xl border cursor-pointer ${
                selected?.id === p.id
                  ? 'bg-amber-500/15 border-amber-500/40'
                  : 'bg-zinc-900/50 border-zinc-800 hover:bg-zinc-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-zinc-100 truncate">{p.name}</span>
                {p.isActive && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">默认</span>}
              </div>
              <div className="text-[11px] text-zinc-400 mt-1">
                已启用 {p.prompts.filter((b) => b.enabled).length} / {p.prompts.length} 条 · Temp {p.temperature}
              </div>
            </div>
          ))}
        </div>
      </div>
      )}

      {(!isMobileLayout || mobilePage === 'detail') && (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {isMobileLayout && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90">
            <button
              onClick={() => {
                if (isDirty && !window.confirm('当前预设存在未保存的修改，确定放弃并返回吗？')) return;
                setMobilePage('list');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100"
            >
              ← 返回预设列表
            </button>
            <span className="text-xs font-semibold text-zinc-200 truncate">{selected?.name || '预设详情'}</span>
            {selected && (
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 text-white text-xs font-medium shrink-0"
              >
                <Save className="w-3 h-3" /> {isDirty ? '保存*' : '保存'}
              </button>
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {!selected ? (
          <div className="h-full flex items-center justify-center text-sm text-zinc-500">选择或导入一套预设</div>
        ) : (
          <div className="max-w-4xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[220px]">
                <input
                  value={selected.name}
                  onChange={(e) => setSelected({ ...selected, name: e.target.value })}
                  placeholder="预设名称..."
                  className="w-full text-base font-bold text-zinc-100 bg-transparent border-b border-zinc-800 focus:border-amber-500 focus:outline-none pb-0.5"
                />
                <div className="text-xs text-zinc-400 mt-1">
                  绿色标签 = 静态缓存区（放前部锁缓存），琥珀标签 = 动态注入区（放尾部 / @D 深度）
                </div>
              </div>
              <div className="flex items-center gap-2">
                {!selected.isActive && (
                  <button
                    onClick={() => handleActivate(selected.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 text-xs"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> 设为默认
                  </button>
                )}
                <button
                  onClick={addCustomBlock}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增条目
                </button>
                <button
                  onClick={handleSave}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> {isDirty ? '保存*' : '保存'}
                  {isDirty && <span className="text-[10px] px-1 rounded bg-white/20 text-amber-50">未保存</span>}
                </button>
                <button
                  onClick={() => handleDuplicate(selected.id)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="复制预设"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleExportPreset(selected)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="导出预设 JSON"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  onClick={async () => {
                    try {
                      const assets = await api.getPresetLinkedAssets(selected.id);
                      setDeleteTarget({ id: selected.id, name: selected.name, assets });
                    } catch {
                      if (!window.confirm('确定删除这套预设？')) return;
                      await api.deletePreset(selected.id);
                      setSelected(null);
                      onRefresh();
                    }
                  }}
                  className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Non-blocking Duplicate Feature Conflict Radar */}
            <ConflictBanner
              presetId={selected.id}
              presets={presets}
              onActionApplied={async () => {
                onRefresh();
                const all = await api.listPresets();
                const fresh = all.find((p) => p.id === selected.id);
                if (fresh) setSelected(fresh);
              }}
            />

            {/* Sampling params */}
            <div className="grid grid-cols-3 gap-3 bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Temperature ({selected.temperature})</label>
                <input
                  type="number"
                  step="0.05"
                  value={selected.temperature}
                  onChange={(e) => setSelected({ ...selected, temperature: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Top-P ({selected.topP})</label>
                <input
                  type="number"
                  step="0.01"
                  value={selected.topP}
                  onChange={(e) => setSelected({ ...selected, topP: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                />
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">最大输出 Token</label>
                <input
                  type="number"
                  step="256"
                  value={selected.maxTokens}
                  onChange={(e) => setSelected({ ...selected, maxTokens: Number(e.target.value) })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={blockSearch}
                  onChange={(e) => setBlockSearch(e.target.value)}
                  placeholder="搜索提示词条目名称或内容..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-amber-500"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyEnabled}
                  onChange={(e) => setOnlyEnabled(e.target.checked)}
                  className="accent-amber-500"
                />
                仅显示已启用条目
              </label>
            </div>

            <div className="space-y-2.5">
              {(() => {
                const q = blockSearch.trim().toLowerCase();
                const filtered = selected.prompts
                  .map((b, idx) => ({ b, idx }))
                  .filter(({ b }) => {
                    if (onlyEnabled && !b.enabled) return false;
                    if (q && !b.name.toLowerCase().includes(q) && !b.content.toLowerCase().includes(q)) return false;
                    return true;
                  });
                return (
                  <>
                    {filtered.slice(0, visibleBlocks).map(({ b, idx }) => (
                      <div
                        key={`${b.identifier}-${idx}`}
                        className={`rounded-xl border p-3 space-y-2 ${
                          b.enabled ? 'bg-zinc-900/80 border-zinc-700/80' : 'bg-zinc-950 border-zinc-800/60 opacity-60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={b.enabled}
                              onChange={(e) => updateBlock(idx, { enabled: e.target.checked })}
                              className="accent-amber-500"
                            />
                            <span className="text-xs font-semibold text-zinc-100">{b.name}</span>
                            {b.marker && <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">占位符</span>}
                          </div>

                          <div className="flex items-center gap-1.5 text-[11px]">
                            <button
                              onClick={() =>
                                updateBlock(idx, { zone: b.zone === 'static_cache' ? 'dynamic_tail' : 'static_cache' })
                              }
                              className={`px-2 py-0.5 rounded border ${
                                b.zone === 'static_cache'
                                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                                  : 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                              }`}
                            >
                              {b.zone === 'static_cache' ? '静态缓存区' : '动态注入区'}
                            </button>
                            <select
                              value={b.injectionPosition}
                              onChange={(e) => updateBlock(idx, { injectionPosition: Number(e.target.value) as 0 | 1 })}
                              className="bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-300"
                            >
                              <option value={0}>顺序排布</option>
                              <option value={1}>按深度 @D</option>
                            </select>
                            {b.injectionPosition === 1 && (
                              <input
                                type="number"
                                value={b.injectionDepth}
                                onChange={(e) => updateBlock(idx, { injectionDepth: Number(e.target.value) })}
                                className="w-12 bg-zinc-950 border border-zinc-700 rounded px-1 py-0.5 text-zinc-200"
                              />
                            )}
                            <button onClick={() => moveBlock(idx, -1)} className="p-1 hover:bg-zinc-800 rounded text-zinc-400">
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => moveBlock(idx, 1)} className="p-1 hover:bg-zinc-800 rounded text-zinc-400">
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {!b.marker && b.enabled && (
                          <textarea
                            rows={3}
                            value={b.content}
                            onChange={(e) => updateBlock(idx, { content: e.target.value })}
                            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-300 focus:outline-none focus:border-amber-500"
                          />
                        )}
                      </div>
                    ))}
                    {filtered.length > visibleBlocks && (
                      <div className="flex items-center justify-center gap-2 pt-2">
                        <button
                          onClick={() => setVisibleBlocks((v) => v + 40)}
                          className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
                        >
                          加载更多 (+40，剩余 {filtered.length - visibleBlocks} 条)
                        </button>
                        <button
                          onClick={() => setVisibleBlocks(filtered.length)}
                          className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-400 border border-zinc-800"
                        >
                          显示全部 ({filtered.length})
                        </button>
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          </div>
        )}
        </div>
      </div>
      )}

      {deleteTarget && (
        <DeleteWithAssetsModal
          entityLabel="预设"
          entityName={deleteTarget.name}
          assets={deleteTarget.assets}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async (payload) => {
            setDeleting(true);
            try {
              await api.deletePreset(deleteTarget.id, payload);
              if (selected?.id === deleteTarget.id) setSelected(null);
              setDeleteTarget(null);
              onRefresh();
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}
    </div>
  );
};
