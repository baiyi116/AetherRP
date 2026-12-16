import React, { useMemo, useState } from 'react';
import { Search, Star, X, Check, Minus, Filter } from 'lucide-react';
import { FAVORITE_TAG, sortTagCountsWithFavoriteFirst } from '../utils/tagIntelligence';

interface FilterModeProps {
  mode: 'filter';
  title?: string;
  allTags: Array<[string, number]>;
  includedTags: string[];
  excludedTags: string[];
  matchMode: 'AND' | 'OR';
  onlyUntagged: boolean;
  onChangeFilter: (next: {
    includedTags: string[];
    excludedTags: string[];
    matchMode: 'AND' | 'OR';
    onlyUntagged: boolean;
  }) => void;
  onClose: () => void;
}

interface SelectModeProps {
  mode: 'select';
  title?: string;
  allTags: Array<[string, number]>;
  selectedTags: string[];
  confirmLabel?: string;
  onConfirmSelect: (tags: string[]) => void;
  onClose: () => void;
}

export type TagPickerModalProps = FilterModeProps | SelectModeProps;

export const TagPickerModal: React.FC<TagPickerModalProps> = (props) => {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<'count' | 'name'>('count');
  const [draftSelected, setDraftSelected] = useState<string[]>(
    props.mode === 'select' ? [...props.selectedTags] : []
  );

  const sortedTags = useMemo(() => {
    const ordered = sortTagCountsWithFavoriteFirst(props.allTags, sortBy);
    const q = query.trim().toLowerCase();
    if (!q) return ordered;
    return ordered.filter(([t]) => t.toLowerCase().includes(q));
  }, [props.allTags, sortBy, query]);

  const cycleFilterTag = (tag: string) => {
    if (props.mode !== 'filter') return;
    const isInc = props.includedTags.includes(tag);
    const isExc = props.excludedTags.includes(tag);
    if (!isInc && !isExc) {
      props.onChangeFilter({
        includedTags: [...props.includedTags, tag],
        excludedTags: props.excludedTags,
        matchMode: props.matchMode,
        onlyUntagged: false,
      });
    } else if (isInc) {
      props.onChangeFilter({
        includedTags: props.includedTags.filter((t) => t !== tag),
        excludedTags: [...props.excludedTags, tag],
        matchMode: props.matchMode,
        onlyUntagged: false,
      });
    } else {
      props.onChangeFilter({
        includedTags: props.includedTags,
        excludedTags: props.excludedTags.filter((t) => t !== tag),
        matchMode: props.matchMode,
        onlyUntagged: false,
      });
    }
  };

  const toggleSelectTag = (tag: string) => {
    setDraftSelected((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div onClick={props.onClose} className="fixed inset-0 bg-black/65 backdrop-blur-[2px]" />
      <div className="relative z-10 w-full max-w-xl max-h-[82vh] bg-zinc-900 border border-zinc-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              {props.title || (props.mode === 'filter' ? '全部标签筛选' : '选择已有标签')}
            </h3>
            <span className="text-[11px] text-zinc-500">({props.allTags.length} 个标签)</span>
          </div>
          <button
            onClick={props.onClose}
            className="p-1 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search + Sort + Filter Controls */}
        <div className="px-4 py-3 border-b border-zinc-800/80 space-y-2.5 bg-zinc-950/40">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标签名..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'count' | 'name')}
              className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-1.5 text-xs text-zinc-300"
            >
              <option value="count">按使用频次</option>
              <option value="name">按名称排序</option>
            </select>
          </div>

          {props.mode === 'filter' && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-zinc-400">
                点击标签切换：<span className="text-indigo-300">包含（蓝）</span> →{' '}
                <span className="text-rose-300">排除（红 -）</span> → 取消
              </span>
              <div className="flex items-center gap-1.5">
                {props.includedTags.length > 1 && (
                  <button
                    onClick={() =>
                      props.onChangeFilter({
                        includedTags: props.includedTags,
                        excludedTags: props.excludedTags,
                        matchMode: props.matchMode === 'AND' ? 'OR' : 'AND',
                        onlyUntagged: props.onlyUntagged,
                      })
                    }
                    className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-indigo-300"
                  >
                    {props.matchMode === 'AND' ? '且 (AND)' : '或 (OR)'}
                  </button>
                )}
                <button
                  onClick={() =>
                    props.onChangeFilter({
                      includedTags: [],
                      excludedTags: [],
                      matchMode: props.matchMode,
                      onlyUntagged: !props.onlyUntagged,
                    })
                  }
                  className={`px-2 py-0.5 rounded border ${
                    props.onlyUntagged
                      ? 'bg-amber-600/30 border-amber-500/50 text-amber-200'
                      : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  仅看无标签
                </button>
                {(props.includedTags.length > 0 || props.excludedTags.length > 0 || props.onlyUntagged) && (
                  <button
                    onClick={() =>
                      props.onChangeFilter({
                        includedTags: [],
                        excludedTags: [],
                        matchMode: props.matchMode,
                        onlyUntagged: false,
                      })
                    }
                    className="px-2 py-0.5 rounded text-rose-300 hover:bg-rose-950/50"
                  >
                    清空全部
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Tag Grid */}
        <div className="flex-1 overflow-y-auto p-4">
          {sortedTags.length === 0 ? (
            <div className="text-center py-10 text-xs text-zinc-500">没有匹配的标签</div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {sortedTags.map(([tag, count]) => {
                const isFav = tag === FAVORITE_TAG;
                if (props.mode === 'filter') {
                  const isInc = props.includedTags.includes(tag);
                  const isExc = props.excludedTags.includes(tag);
                  return (
                    <button
                      key={tag}
                      onClick={() => cycleFilterTag(tag)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs border transition-colors ${
                        isInc
                          ? isFav
                            ? 'bg-amber-500/30 border-amber-400 text-amber-100 font-medium'
                            : 'bg-indigo-600 border-indigo-400 text-white font-medium'
                          : isExc
                          ? 'bg-rose-950/80 border-rose-500/70 text-rose-200 line-through'
                          : isFav
                          ? 'bg-amber-950/35 border-amber-500/40 text-amber-200 hover:bg-amber-950/60'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-white'
                      }`}
                    >
                      {isExc ? (
                        <Minus className="w-3 h-3 text-rose-400 shrink-0" />
                      ) : isFav ? (
                        <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                      ) : isInc ? (
                        <Check className="w-3 h-3 shrink-0" />
                      ) : null}
                      <span>{isFav ? FAVORITE_TAG : `#${tag}`}</span>
                      <span className="text-[10px] opacity-65">{count}</span>
                    </button>
                  );
                }

                const checked = draftSelected.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleSelectTag(tag)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs border transition-colors ${
                      checked
                        ? isFav
                          ? 'bg-amber-500/30 border-amber-400 text-amber-100 font-medium'
                          : 'bg-indigo-600 border-indigo-400 text-white font-medium'
                        : isFav
                        ? 'bg-amber-950/35 border-amber-500/40 text-amber-200 hover:bg-amber-950/60'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:border-zinc-600 hover:text-white'
                    }`}
                  >
                    {isFav ? (
                      <Star className="w-3 h-3 text-amber-400 fill-amber-400 shrink-0" />
                    ) : checked ? (
                      <Check className="w-3 h-3 shrink-0" />
                    ) : null}
                    <span>{isFav ? FAVORITE_TAG : `#${tag}`}</span>
                    <span className="text-[10px] opacity-65">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-950/60 flex items-center justify-between gap-2">
          {props.mode === 'filter' ? (
            <>
              <div className="text-xs text-zinc-400">
                已包含 {props.includedTags.length} 个 · 已排除 {props.excludedTags.length} 个
              </div>
              <button
                onClick={props.onClose}
                className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
              >
                完成筛选
              </button>
            </>
          ) : (
            <>
              <div className="text-xs text-zinc-400">已选择 {draftSelected.length} 个标签</div>
              <div className="flex items-center gap-2">
                <button
                  onClick={props.onClose}
                  className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs"
                >
                  取消
                </button>
                <button
                  onClick={() => {
                    props.onConfirmSelect(draftSelected);
                    props.onClose();
                  }}
                  className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  {props.confirmLabel || '确认应用'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
