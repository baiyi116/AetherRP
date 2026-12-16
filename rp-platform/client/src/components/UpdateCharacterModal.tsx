import React, { useState } from 'react';
import { RefreshCw, Upload, X, BookOpen, AlertTriangle } from 'lucide-react';
import type { CharacterCard } from '../types';
import { api } from '../api';

interface Props {
  character: CharacterCard;
  boundLorebooks: Array<{ id: string; name: string; entryCount: number; sharedWithOtherCount: number }>;
  onCancel: () => void;
  onUpdated: (summary: string) => void;
}

export const UpdateCharacterModal: React.FC<Props> = ({
  character,
  boundLorebooks,
  onCancel,
  onUpdated,
}) => {
  const [file, setFile] = useState<File | null>(null);
  const [lorebookStrategy, setLorebookStrategy] = useState<'replace' | 'keep' | 'append'>('replace');
  const [deleteOldLbIds, setDeleteOldLbIds] = useState<string[]>([]);
  const [syncRegex, setSyncRegex] = useState(true);
  const [syncScripts, setSyncScripts] = useState(true);
  const [updateAvatar, setUpdateAvatar] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleOldLb = (id: string) => {
    setDeleteOldLbIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async () => {
    if (!file) {
      setError('请先选择新版角色卡文件（PNG 或 JSON）');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.updateCharacterCardFile(character.id, file, {
        lorebookStrategy,
        deleteOldLorebookIds: lorebookStrategy === 'replace' ? deleteOldLbIds : [],
        syncRegex,
        syncScripts,
        updateAvatar,
      });
      const parts = [`已更新角色卡「${res.character.name}」（保留全部历史对话与标签）`];
      if (res.newLorebook) {
        parts.push(`导入新版世界书「${res.newLorebook.name}」(${res.newLorebook.entryCount}条)`);
      }
      if (res.deletedOldLorebookCount > 0) {
        parts.push(`移除旧世界书 ${res.deletedOldLorebookCount} 本`);
      }
      if (res.importedRegexCount > 0 || res.importedScriptCount > 0) {
        parts.push(`同步正则 ${res.importedRegexCount} 条 / 脚本 ${res.importedScriptCount} 个`);
      }
      onUpdated(parts.join(' · '));
    } catch (e: any) {
      setError(e?.message || '更新失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-lg max-h-[88dvh] flex flex-col rounded-2xl bg-zinc-900 border border-zinc-700 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-indigo-300 font-semibold text-sm">
            <RefreshCw className="w-4 h-4" />
            更新角色卡版本 — {character.name}
          </div>
          <button onClick={onCancel} className="p-1 text-zinc-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-indigo-950/35 border border-indigo-500/30 text-indigo-200 leading-relaxed">
            原地升级当前角色卡正文、开场白与内置设定，<strong>自动保留该角色的所有历史对话、自定义标签与对话绑定</strong>。
          </div>

          {/* File picker */}
          <div>
            <label className="block text-zinc-300 font-medium mb-1.5">1. 选择新版角色卡文件（PNG / JSON）</label>
            <label className="flex items-center justify-center gap-2 p-4 rounded-xl border border-dashed border-zinc-700 hover:border-indigo-500/60 bg-zinc-950/70 cursor-pointer text-zinc-300 transition">
              <Upload className="w-4 h-4 text-indigo-400" />
              <span className="truncate">{file ? `已选：${file.name}` : '点击选择新版 PNG / JSON 角色卡'}</span>
              <input
                type="file"
                accept=".png,.json"
                className="hidden"
                onChange={(e) => {
                  setFile(e.target.files?.[0] || null);
                  setError(null);
                }}
              />
            </label>
          </div>

          {/* Lorebook Strategy */}
          <div className="space-y-2">
            <div className="text-zinc-300 font-medium flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-violet-400" />
              2. 世界书（Lorebook）处理策略
            </div>
            <div className="space-y-1.5">
              {([
                {
                  id: 'replace',
                  title: '导入新版世界书并替换绑定（推荐）',
                  desc: '若新版卡内嵌世界书，自动导入为新世界书并切换角色卡绑定至新版；原版默认保留在世界书库中（下方可勾选清理）。',
                },
                {
                  id: 'keep',
                  title: '保留原版世界书绑定（不导入新版世界书）',
                  desc: '仅更新角色卡正文与设定，继续使用你之前修改过的原版世界书。',
                },
                {
                  id: 'append',
                  title: '保留原版，同时追加绑定新版世界书',
                  desc: '两本世界书同时生效，适合手动对比或增量迁移条目。',
                },
              ] as const).map((opt) => (
                <label
                  key={opt.id}
                  className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                    lorebookStrategy === opt.id
                      ? 'bg-indigo-950/35 border-indigo-500/50 text-zinc-100'
                      : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="lb_strategy"
                    checked={lorebookStrategy === opt.id}
                    onChange={() => setLorebookStrategy(opt.id)}
                    className="mt-0.5 accent-indigo-500"
                  />
                  <div>
                    <div className="font-medium text-zinc-200">{opt.title}</div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">{opt.desc}</div>
                  </div>
                </label>
              ))}
            </div>

            {lorebookStrategy === 'replace' && boundLorebooks.length > 0 && (
              <div className="p-3 rounded-xl bg-zinc-950/80 border border-zinc-800 space-y-1.5">
                <div className="text-[11px] text-zinc-400">可选：替换后顺手移除以下旧版世界书（默认不勾选，留在世界书库备份）：</div>
                {boundLorebooks.map((lb) => (
                  <label
                    key={lb.id}
                    className="flex items-center gap-2 px-2 py-1 rounded hover:bg-zinc-900 cursor-pointer text-zinc-300"
                  >
                    <input
                      type="checkbox"
                      checked={deleteOldLbIds.includes(lb.id)}
                      onChange={() => toggleOldLb(lb.id)}
                      className="accent-rose-500"
                    />
                    <span className="flex-1 truncate">{lb.name}</span>
                    <span className="text-[10px] text-zinc-500">{lb.entryCount} 条</span>
                    {lb.sharedWithOtherCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                        <AlertTriangle className="w-2.5 h-2.5" /> 共用中
                      </span>
                    )}
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Sync options */}
          <div className="p-3 rounded-xl bg-zinc-950/70 border border-zinc-800 space-y-2">
            <div className="text-[11px] font-medium text-zinc-400">3. 同步更新项</div>
            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input type="checkbox" checked={updateAvatar} onChange={(e) => setUpdateAvatar(e.target.checked)} className="accent-indigo-500" />
              同步更新角色头像（仅 PNG 卡有效）
            </label>
            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input type="checkbox" checked={syncRegex} onChange={(e) => setSyncRegex(e.target.checked)} className="accent-indigo-500" />
              同步更新该角色卡内置正则规则
            </label>
            <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
              <input type="checkbox" checked={syncScripts} onChange={(e) => setSyncScripts(e.target.checked)} className="accent-indigo-500" />
              同步更新该角色卡内置 TavernHelper 脚本
            </label>
          </div>

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-950/50 border border-rose-500/40 text-rose-200">{error}</div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={submitting}
            className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
          >
            取消
          </button>
          <button
            onClick={handleSubmit}
            disabled={submitting || !file}
            className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs text-white font-medium"
          >
            {submitting ? '正在更新...' : '确认更新角色卡'}
          </button>
        </div>
      </div>
    </div>
  );
};
