import React, { useState } from 'react';
import { BookOpen, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import type { Lorebook } from '../types';

interface Props {
  title: string;
  lorebooks: Lorebook[];
  selectedIds: string[];
  onChange: (nextIds: string[]) => void;
}

export const LorebookBinder: React.FC<Props> = ({ title, lorebooks, selectedIds, onChange }) => {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');

  const selectedBooks = lorebooks.filter((lb) => selectedIds.includes(lb.id));
  const filteredBooks = lorebooks.filter((lb) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      lb.name.toLowerCase().includes(q) ||
      (lb.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const toggle = (id: string) => {
    if (selectedIds.includes(id)) {
      onChange(selectedIds.filter((x) => x !== id));
    } else {
      onChange([...selectedIds, id]);
    }
  };

  return (
    <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl overflow-hidden">
      {/* Collapsible Header */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-zinc-800/60 transition-colors text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          {expanded ? (
            <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
          )}
          <BookOpen className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="text-xs font-medium text-zinc-200 truncate">{title}</span>
          <span className="text-[11px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 shrink-0">
            已选 {selectedIds.length} 本
          </span>
        </div>
        <span className="text-[11px] text-zinc-500 shrink-0">{expanded ? '点击收起' : '点击展开选择'}</span>
      </button>

      {/* Selected chips preview when collapsed */}
      {!expanded && selectedBooks.length > 0 && (
        <div className="px-3.5 pb-2.5 flex flex-wrap gap-1.5">
          {selectedBooks.map((lb) => (
            <span
              key={lb.id}
              className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-violet-200"
            >
              {lb.name}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggle(lb.id);
                }}
                className="hover:text-white"
                title="移除绑定"
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Expanded Picker */}
      {expanded && (
        <div className="px-3.5 pb-3 pt-1 border-t border-zinc-800/80 space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索世界书名称或标签..."
              className="w-full bg-zinc-950 border border-zinc-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
            />
          </div>

          {filteredBooks.length === 0 ? (
            <div className="text-xs text-zinc-500 py-3 text-center">
              {lorebooks.length === 0 ? '暂无世界书，请先在「世界书」页面导入' : '没有匹配的世界书'}
            </div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1 pr-1">
              {filteredBooks.map((lb) => {
                const active = selectedIds.includes(lb.id);
                return (
                  <label
                    key={lb.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg cursor-pointer text-xs transition-colors ${
                      active ? 'bg-violet-500/15 text-violet-100' : 'hover:bg-zinc-800/70 text-zinc-300'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggle(lb.id)}
                        className="accent-violet-500 shrink-0"
                      />
                      <span className="truncate">{lb.name}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(lb.tags || []).slice(0, 2).map((t) => (
                        <span key={t} className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                          {t}
                        </span>
                      ))}
                      <span className="text-[10px] text-zinc-500">{lb.entries.length}条</span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
