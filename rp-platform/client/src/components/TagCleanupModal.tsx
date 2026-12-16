import React, { useMemo, useState } from 'react';
import { Sparkles, Trash2, GitMerge, X, CheckSquare, Square, Loader2 } from 'lucide-react';
import type { CharacterCard } from '../types';
import { analyzeRedundantTags, type RedundantReason, type RedundantTagItem } from '../utils/tagIntelligence';

interface Props {
  characters: CharacterCard[];
  currentCharacterId?: string | null;
  onApplyCleanup: (selectedItems: RedundantTagItem[]) => Promise<void>;
  onClose: () => void;
}

const REASON_META: Record<RedundantReason, { title: string; badgeClass: string; desc: string }> = {
  synonym_merge: {
    title: '跨语言 / 近义重复标签（建议合并）',
    badgeClass: 'bg-sky-950/60 border-sky-500/40 text-sky-300',
    desc: '同一含义存在中英文或近义分裂，合并后可减少标签总数',
  },
  platform_noise: {
    title: '平台水词 / 过宽泛通用标签（如 Chub.ai 导入残留）',
    badgeClass: 'bg-amber-950/60 border-amber-500/40 text-amber-300',
    desc: '如 OC、RP、V3、AnyPOV、基础外貌词等低区分度标签',
  },
  excess_singleton: {
    title: '单卡过多标签中的孤立细碎词',
    badgeClass: 'bg-violet-950/60 border-violet-500/40 text-violet-300',
    desc: '单卡超过 6 个标签且全库仅出现 1 次的细碎标签',
  },
  malformed: {
    title: '过长句子 / 纯数字无效标签',
    badgeClass: 'bg-rose-950/60 border-rose-500/40 text-rose-300',
    desc: '超过 18 字符或无意义符号编号',
  },
};

const REASON_ORDER: RedundantReason[] = ['synonym_merge', 'platform_noise', 'excess_singleton', 'malformed'];

export const TagCleanupModal: React.FC<Props> = ({
  characters,
  currentCharacterId,
  onApplyCleanup,
  onClose,
}) => {
  const [scope, setScope] = useState<'current' | 'all'>(currentCharacterId ? 'current' : 'all');
  const [applying, setApplying] = useState(false);

  const items = useMemo(
    () => analyzeRedundantTags(characters, scope === 'current' ? currentCharacterId : null),
    [characters, scope, currentCharacterId]
  );

  // Default check platform_noise, synonym_merge, malformed; leave excess_singleton unchecked by default for safety
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => {
    const initial = analyzeRedundantTags(characters, currentCharacterId || null);
    return new Set(initial.filter((x) => x.reason !== 'excess_singleton').map((x) => x.id));
  });

  const switchScope = (nextScope: 'current' | 'all') => {
    setScope(nextScope);
    const nextItems = analyzeRedundantTags(characters, nextScope === 'current' ? currentCharacterId : null);
    setCheckedIds(new Set(nextItems.filter((x) => x.reason !== 'excess_singleton').map((x) => x.id)));
  };

  const toggleItem = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGroup = (reason: RedundantReason) => {
    const groupIds = items.filter((x) => x.reason === reason).map((x) => x.id);
    const allSelected = groupIds.length > 0 && groupIds.every((id) => checkedIds.has(id));
    setCheckedIds((prev) => {
      const next = new Set(prev);
      for (const id of groupIds) {
        if (allSelected) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };

  const selectedItems = items.filter((x) => checkedIds.has(x.id));

  const handleConfirm = async () => {
    if (selectedItems.length === 0) return;
    setApplying(true);
    try {
      await onApplyCleanup(selectedItems);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={onClose} className="fixed inset-0 bg-black/65 backdrop-blur-[2px]" />
      <div className="relative z-10 w-full max-w-2xl max-h-[84vh] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" />
              本地冗余标签整理（零 Token 消耗）
            </h3>
            <p className="text-[11px] text-zinc-400 mt-0.5">
              纯本地规则扫描 Chub.ai 等平台导入的水词、跨语言重复与孤立细碎标签，勾选确认后才会修改。
            </p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scope Switch */}
        {currentCharacterId && (
          <div className="px-4 py-2 border-b border-zinc-800/80 bg-zinc-950/40 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => switchScope('current')}
                className={`px-2.5 py-1 rounded-lg border ${
                  scope === 'current'
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                仅扫描当前角色卡
              </button>
              <button
                onClick={() => switchScope('all')}
                className={`px-2.5 py-1 rounded-lg border ${
                  scope === 'all'
                    ? 'bg-indigo-600 border-indigo-500 text-white'
                    : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                扫描全部角色卡 ({characters.length})
              </button>
            </div>
            <span className="text-zinc-400">共检出 {items.length} 条可优化项</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {items.length === 0 ? (
            <div className="text-center py-12 text-xs text-zinc-400 space-y-1">
              <div className="text-emerald-400 font-medium">当前范围内未发现明显的冗余或重复标签</div>
              <div className="text-zinc-500">你的标签库已经非常整洁！</div>
            </div>
          ) : (
            REASON_ORDER.map((reason) => {
              const group = items.filter((x) => x.reason === reason);
              if (group.length === 0) return null;
              const meta = REASON_META[reason];
              const allChecked = group.every((x) => checkedIds.has(x.id));
              return (
                <div key={reason} className="bg-zinc-950/60 border border-zinc-800 rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-zinc-900/70 border-b border-zinc-800 flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-zinc-200 flex items-center gap-2">
                        <span>{meta.title}</span>
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.badgeClass}`}>
                          {group.length}
                        </span>
                      </div>
                      <div className="text-[10px] text-zinc-500">{meta.desc}</div>
                    </div>
                    <button
                      onClick={() => toggleGroup(reason)}
                      className="text-[11px] px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 shrink-0"
                    >
                      {allChecked ? '取消全选' : '全选此类'}
                    </button>
                  </div>
                  <div className="divide-y divide-zinc-800/60 max-h-56 overflow-y-auto">
                    {group.map((item) => {
                      const checked = checkedIds.has(item.id);
                      return (
                        <div
                          key={item.id}
                          onClick={() => toggleItem(item.id)}
                          className="px-3 py-2 flex items-center justify-between gap-3 cursor-pointer hover:bg-zinc-900/60 text-xs"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            {checked ? (
                              <CheckSquare className="w-4 h-4 text-indigo-400 shrink-0" />
                            ) : (
                              <Square className="w-4 h-4 text-zinc-600 shrink-0" />
                            )}
                            <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-100 font-medium shrink-0">
                              #{item.tag}
                            </span>
                            {item.action === 'merge' && item.mergeTarget ? (
                              <span className="inline-flex items-center gap-1 text-sky-300 shrink-0">
                                <GitMerge className="w-3.5 h-3.5" /> → #{item.mergeTarget}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-rose-300 shrink-0">
                                <Trash2 className="w-3 h-3" /> 移除
                              </span>
                            )}
                            <span className="text-[11px] text-zinc-500 truncate">{item.reasonLabel}</span>
                          </div>
                          {scope === 'all' && (
                            <span className="text-[11px] text-zinc-400 truncate max-w-[130px] shrink-0">
                              {item.characterName}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-2">
          <span className="text-xs text-zinc-400">已勾选 {selectedItems.length} 条变更</span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs"
            >
              取消
            </button>
            <button
              onClick={handleConfirm}
              disabled={selectedItems.length === 0 || applying}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium"
            >
              {applying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              应用选中整理 ({selectedItems.length})
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
