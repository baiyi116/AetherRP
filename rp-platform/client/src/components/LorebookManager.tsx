import React, { useEffect, useMemo, useState } from 'react';
import {
  Upload,
  Trash2,
  Save,
  Globe,
  Search,
  Tag,
  X,
  ChevronDown,
  ChevronRight,
  Plus,
  Download,
  ChevronsUpDown,
  Sparkles,
  Sliders,
  Star,
  Filter,
  Minus,
  Users,
  MessageSquare,
  UserCheck,
} from 'lucide-react';
import type { CharacterCard, ChatSession, Lorebook, LorebookEntry, Persona, Phase2Config } from '../types';
import { api } from '../api';
import { DeleteWithAssetsModal, type LinkedAssetsData } from './DeleteWithAssetsModal';
import { TagPickerModal } from './TagPickerModal';
import {
  FAVORITE_TAG,
  sortTagCountsWithFavoriteFirst,
  sortTagsWithFavoriteFirst,
} from '../utils/tagIntelligence';
import { buildLorebookBindingMap, type LorebookCategory } from '../utils/lorebookClassifier';

interface Props {
  lorebooks: Lorebook[];
  characters: CharacterCard[];
  personas: Persona[];
  chats: ChatSession[];
  isMobileLayout?: boolean;
  onRefresh: () => void;
}

export const LorebookManager: React.FC<Props> = ({
  lorebooks,
  characters,
  personas,
  chats,
  isMobileLayout = false,
  onRefresh,
}) => {
  const [selected, setSelected] = useState<Lorebook | null>(lorebooks[0] || null);
  const [mobilePage, setMobilePage] = useState<'list' | 'detail'>('list');
  const [categoryTab, setCategoryTab] = useState<'all' | LorebookCategory>('general');
  const [bookSearch, setBookSearch] = useState('');
  const [includedTags, setIncludedTags] = useState<string[]>([]);
  const [excludedTags, setExcludedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'AND' | 'OR'>('AND');
  const [onlyUntagged, setOnlyUntagged] = useState(false);
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [tagInput, setTagInput] = useState('');

  const [entrySearch, setEntrySearch] = useState('');
  const [entryFilter, setEntryFilter] = useState<'all' | 'enabled' | 'constant'>('all');
  const [visibleEntries, setVisibleEntries] = useState(40);
  const [collapsedEntries, setCollapsedEntries] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; assets: LinkedAssetsData } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [dragging, setDragging] = useState(false);

  const savedSnapshot = selected ? lorebooks.find((lb) => lb.id === selected.id) : null;
  const isDirty = Boolean(selected && savedSnapshot && JSON.stringify(selected) !== JSON.stringify(savedSnapshot));

  // Auto-collapse entries when switching to a large lorebook (> 20 entries) for snappy rendering
  useEffect(() => {
    setVisibleEntries(40);
    if (selected && selected.entries.length > 20) {
      const map: Record<string, boolean> = {};
      for (const e of selected.entries) map[e.uid] = true;
      setCollapsedEntries(map);
    } else {
      setCollapsedEntries({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.id]);
  const [msg, setMsg] = useState<string | null>(null);
  const [phase2Cfg, setPhase2Cfg] = useState<Phase2Config | null>(null);
  const [showEngineCfg, setShowEngineCfg] = useState(false);
  const [generatingCatalog, setGeneratingCatalog] = useState(false);

  useEffect(() => {
    api.getPhase2Config().then(setPhase2Cfg).catch(() => {});
  }, []);

  const handleSavePhase2 = async () => {
    if (!phase2Cfg) return;
    const saved = await api.savePhase2Config(phase2Cfg);
    setPhase2Cfg(saved);
    setMsg('四层世界书触发引擎配置已保存');
  };

  const handleGenerateCatalog = async (forceAll = false) => {
    if (!selected) return;
    setGeneratingCatalog(true);
    setMsg('正在调用副手模型自动分析并生成世界书简介目录...');
    try {
      const res = await api.generateLorebookCatalog(selected.id, forceAll);
      setSelected(res.lorebook);
      onRefresh();
      setMsg(`目录生成完成！本次为 ${res.generatedCount} 条条目生成了简介摘要`);
    } catch (e: any) {
      setMsg(`目录生成失败: ${e.message}`);
    } finally {
      setGeneratingCatalog(false);
    }
  };

  const bindingMap = useMemo(
    () => buildLorebookBindingMap(lorebooks, characters, personas, chats),
    [lorebooks, characters, personas, chats]
  );

  const categoryCounts = useMemo(() => {
    const counts = { all: lorebooks.length, general: 0, character: 0, chat_crystallized: 0 };
    for (const lb of lorebooks) {
      const cat = bindingMap.get(lb.id)?.category || 'general';
      counts[cat]++;
    }
    return counts;
  }, [lorebooks, bindingMap]);

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const lb of lorebooks) {
      for (const t of lb.tags || []) {
        const clean = t.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return sortTagCountsWithFavoriteFirst(Array.from(counts.entries()), 'count');
  }, [lorebooks]);

  const filteredBooks = useMemo(() => {
    const q = bookSearch.trim().toLowerCase();
    const list = lorebooks.filter((lb) => {
      const meta = bindingMap.get(lb.id);
      if (categoryTab !== 'all' && meta?.category !== categoryTab) return false;
      const tags = lb.tags || [];
      if (onlyUntagged && tags.length > 0) return false;
      if (!onlyUntagged) {
        if (excludedTags.length > 0 && excludedTags.some((t) => tags.includes(t))) return false;
        if (includedTags.length > 0) {
          if (tagMatchMode === 'AND') {
            if (!includedTags.every((t) => tags.includes(t))) return false;
          } else {
            if (!includedTags.some((t) => tags.includes(t))) return false;
          }
        }
      }
      if (!q) return true;
      const boundText = [
        ...(meta?.boundCharacters.map((c) => c.name) || []),
        ...(meta?.boundPersonas.map((p) => p.name) || []),
        ...(meta?.boundChats.map((ch) => `${ch.title} ${ch.characterName}`) || []),
      ]
        .join(' ')
        .toLowerCase();
      return (
        lb.name.toLowerCase().includes(q) ||
        lb.description.toLowerCase().includes(q) ||
        tags.some((t) => t.toLowerCase().includes(q)) ||
        boundText.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const aFav = (a.tags || []).includes(FAVORITE_TAG) ? 1 : 0;
      const bFav = (b.tags || []).includes(FAVORITE_TAG) ? 1 : 0;
      if (aFav !== bFav) return bFav - aFav;
      if (a.enabledGlobal !== b.enabledGlobal) return Number(b.enabledGlobal) - Number(a.enabledGlobal);
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }, [lorebooks, bindingMap, categoryTab, bookSearch, includedTags, excludedTags, tagMatchMode, onlyUntagged]);

  const handleToggleFavoriteBook = async (lb: Lorebook) => {
    const cur = lb.tags || [];
    const next = cur.includes(FAVORITE_TAG)
      ? cur.filter((t) => t !== FAVORITE_TAG)
      : sortTagsWithFavoriteFirst([FAVORITE_TAG, ...cur]);
    const updated = await api.updateLorebook(lb.id, { tags: next });
    if (selected?.id === lb.id) setSelected(updated);
    onRefresh();
  };

  const handleQuickToggleGlobal = async (lb: Lorebook) => {
    const updated = await api.updateLorebook(lb.id, { enabledGlobal: !lb.enabledGlobal });
    if (selected?.id === lb.id) setSelected(updated);
    onRefresh();
    setMsg(updated.enabledGlobal ? `已设为全局启用：「${updated.name}」` : `已取消全局启用：「${updated.name}」`);
  };

  const toggleQuickTag = (tag: string) => {
    setOnlyUntagged(false);
    setExcludedTags((prev) => prev.filter((t) => t !== tag));
    setIncludedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    try {
      let last: Lorebook | null = null;
      for (const f of Array.from(files)) {
        last = await api.importLorebook(f);
      }
      onRefresh();
      if (last) setSelected(last);
      setMsg(`成功导入 ${files.length} 本世界书`);
    } catch (e: any) {
      setMsg(`导入失败: ${e.message}`);
    }
  };

  const handleSave = async () => {
    if (!selected) return;
    const updated = await api.updateLorebook(selected.id, selected);
    setSelected(updated);
    onRefresh();
    setMsg('世界书已保存');
  };

  const handleCreateBook = async () => {
    const created = await api.createLorebook({ name: '新世界书', description: '', entries: [], tags: [] });
    onRefresh();
    setSelected(created);
    setMsg('已创建新世界书');
  };

  const handleAddEntry = () => {
    if (!selected) return;
    const newEntry: LorebookEntry = {
      uid: `entry_${Date.now()}`,
      title: `新条目 ${selected.entries.length + 1}`,
      keys: [],
      secondaryKeys: [],
      content: '',
      enabled: true,
      constant: false,
      selective: false,
      order: 100,
      position: 'after_char',
      depth: 4,
      role: 'system',
      probability: 100,
      excludeRecursion: false,
    };
    setSelected({ ...selected, entries: [newEntry, ...selected.entries] });
  };

  const handleDeleteEntry = (uid: string) => {
    if (!selected) return;
    setSelected({ ...selected, entries: selected.entries.filter((e) => e.uid !== uid) });
  };

  const handleToggleCollapseAll = () => {
    if (!selected) return;
    const anyExpanded = selected.entries.some((e) => !collapsedEntries[e.uid]);
    const next: Record<string, boolean> = {};
    for (const e of selected.entries) next[e.uid] = anyExpanded;
    setCollapsedEntries(next);
  };

  const handleExportLorebook = (lb: Lorebook) => {
    const entriesObj: Record<string, any> = {};
    lb.entries.forEach((e, idx) => {
      entriesObj[String(idx)] = {
        uid: idx,
        comment: e.title,
        key: e.keys,
        keysecondary: e.secondaryKeys,
        content: e.content,
        disable: !e.enabled,
        constant: e.constant,
        selective: e.selective,
        order: e.order,
        position: e.position === 'before_char' ? 0 : e.position === 'at_depth' ? 4 : 1,
        depth: e.depth,
        probability: e.probability,
        excludeRecursion: e.excludeRecursion,
      };
    });
    const blob = new Blob([JSON.stringify({ name: lb.name, description: lb.description, entries: entriesObj }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${lb.name}.json`;
    a.click();
  };

  const updateEntry = (uid: string, patch: Partial<LorebookEntry>) => {
    if (!selected) return;
    setSelected({
      ...selected,
      entries: selected.entries.map((e) => (e.uid === uid ? { ...e, ...patch } : e)),
    });
  };

  const addTagsToSelected = () => {
    if (!selected || !tagInput.trim()) return;
    const incoming = tagInput
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    const merged = Array.from(new Set([...(selected.tags || []), ...incoming]));
    setSelected({ ...selected, tags: merged });
    setTagInput('');
  };

  const removeTagFromSelected = (tag: string) => {
    if (!selected) return;
    setSelected({ ...selected, tags: (selected.tags || []).filter((t) => t !== tag) });
  };

  const filteredEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    return (selected?.entries || []).filter((e) => {
      if (entryFilter === 'enabled' && !e.enabled) return false;
      if (entryFilter === 'constant' && !e.constant) return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.keys.join(',').toLowerCase().includes(q) ||
        e.content.toLowerCase().includes(q)
      );
    });
  }, [selected, entrySearch, entryFilter]);

  const showListPane = !isMobileLayout || mobilePage === 'list';
  const showDetailPane = !isMobileLayout || mobilePage === 'detail';

  return (
    <div className="h-full flex flex-col lg:flex-row bg-zinc-950 overflow-hidden">
      {/* Left Lorebook list with 3-category auto tabs, search & tags */}
      {showListPane && (
      <div
        className={
          isMobileLayout
            ? 'flex-1 w-full min-h-0 p-3 flex flex-col gap-2.5 overflow-hidden'
            : 'w-full lg:w-[370px] max-h-[42dvh] lg:max-h-none shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 p-3.5 flex flex-col gap-2.5 overflow-hidden'
        }
      >
        <div className="flex items-center justify-between shrink-0">
          <h2 className="text-sm font-semibold text-zinc-100">
            世界书库 ({filteredBooks.length}/{lorebooks.length})
          </h2>
          <button
            onClick={handleCreateBook}
            className="text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" /> 新建
          </button>
        </div>

        {/* 4-Tab Auto Classification Bar */}
        <div className="grid grid-cols-4 gap-1 shrink-0 text-[11px]">
          {(
            [
              ['general', '通用/全局', categoryCounts.general],
              ['character', '角色绑定', categoryCounts.character],
              ['chat_crystallized', '对话沉淀', categoryCounts.chat_crystallized],
              ['all', '全部', categoryCounts.all],
            ] as const
          ).map(([key, label, count]) => (
            <button
              key={key}
              onClick={() => setCategoryTab(key)}
              className={`py-1.5 px-1 rounded-lg border text-center transition-colors truncate ${
                categoryTab === key
                  ? 'bg-violet-600/25 border-violet-500/60 text-violet-100 font-medium'
                  : 'bg-zinc-900/70 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
              title={`${label} (${count})`}
            >
              {label} <span className="opacity-70">{count}</span>
            </button>
          ))}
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
          className={`shrink-0 flex items-center justify-center gap-2 py-2 px-3 border border-dashed rounded-xl cursor-pointer transition-colors ${
            dragging ? 'border-violet-400 bg-violet-950/40' : 'border-zinc-700 hover:border-violet-500 bg-zinc-900/50'
          }`}
        >
          <Upload className="w-3.5 h-3.5 text-violet-400 shrink-0" />
          <span className="text-xs text-zinc-200 font-medium truncate">拖拽或点击导入 ST 世界书 JSON</span>
          <input type="file" accept=".json" multiple className="hidden" onChange={(e) => handleImport(e.target.files)} />
        </label>

        {/* Search books (matches name, tags, and live bound character/persona/chat names!) */}
        <div className="relative shrink-0">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={bookSearch}
            onChange={(e) => setBookSearch(e.target.value)}
            placeholder="搜索书名、标签、绑定角色或对话名..."
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
          />
        </div>

        {/* Compact Single-Row Scrollable Tag Filter + Modal Trigger */}
        <div className="shrink-0 space-y-1">
          <div className="flex items-center gap-1.5">
            <div className="flex-1 flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {allTags.slice(0, 12).map(([tag, count]) => {
                const isFav = tag === FAVORITE_TAG;
                const isInc = includedTags.includes(tag);
                const isExc = excludedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleQuickTag(tag)}
                    className={`shrink-0 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                      isInc
                        ? isFav
                          ? 'bg-amber-500/30 border-amber-400 text-amber-100'
                          : 'bg-violet-600 border-violet-500 text-white'
                        : isExc
                        ? 'bg-rose-950/70 border-rose-500/60 text-rose-200 line-through'
                        : isFav
                        ? 'bg-amber-950/35 border-amber-500/40 text-amber-200'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {isFav && <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}
                    {isExc && <Minus className="w-2.5 h-2.5 text-rose-400" />}
                    <span>{isFav ? FAVORITE_TAG : `#${tag}`}</span>
                    <span className="opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => setShowTagPicker(true)}
              className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] ${
                includedTags.length > 0 || excludedTags.length > 0 || onlyUntagged
                  ? 'bg-violet-600/25 border-violet-500/60 text-violet-200'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
              }`}
              title="打开全部标签筛选弹窗"
            >
              <Filter className="w-3 h-3 text-violet-400" /> 全部
            </button>
          </div>
          {(includedTags.length > 0 || excludedTags.length > 0 || onlyUntagged) && (
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              {onlyUntagged && <span className="px-1.5 py-0.5 rounded bg-amber-600/25 text-amber-200">仅无标签</span>}
              {includedTags.map((t) => (
                <span key={t} className="px-1.5 py-0.5 rounded bg-violet-600/30 text-violet-200">
                  +{t}
                </span>
              ))}
              {excludedTags.map((t) => (
                <span key={t} className="px-1.5 py-0.5 rounded bg-rose-950/70 text-rose-200">
                  -{t}
                </span>
              ))}
              <button
                onClick={() => {
                  setIncludedTags([]);
                  setExcludedTags([]);
                  setOnlyUntagged(false);
                }}
                className="text-zinc-400 hover:text-white underline ml-1"
              >
                清空
              </button>
            </div>
          )}
        </div>

        {msg && (
          <div className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg bg-violet-950/60 border border-violet-500/30 text-violet-200 flex items-center justify-between gap-2">
            <span className="truncate">{msg}</span>
            <button onClick={() => setMsg(null)} className="text-violet-300 hover:text-white shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact High-Density Lorebook List */}
        <div className="space-y-1.5 flex-1 min-h-0 overflow-y-auto pr-0.5">
          {filteredBooks.length === 0 ? (
            <div className="text-center py-10 text-xs text-zinc-500">当前分类下暂无匹配的世界书</div>
          ) : (
            filteredBooks.map((lb) => {
              const meta = bindingMap.get(lb.id);
              const isFav = (lb.tags || []).includes(FAVORITE_TAG);
              const enabledCount = lb.entries.filter((e) => e.enabled).length;
              return (
                <div
                  key={lb.id}
                  onClick={() => {
                    setSelected(lb);
                    setEntrySearch('');
                    if (isMobileLayout) setMobilePage('detail');
                  }}
                  className={`group px-2.5 py-2 rounded-xl border cursor-pointer transition-colors ${
                    selected?.id === lb.id
                      ? 'bg-violet-600/15 border-violet-500/50'
                      : 'bg-zinc-900/50 border-zinc-800/80 hover:bg-zinc-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-xs font-semibold text-zinc-100 truncate">{lb.name}</span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] text-zinc-500">
                        {enabledCount}/{lb.entries.length}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleToggleFavoriteBook(lb);
                        }}
                        className={`p-1 rounded transition-colors ${
                          isFav
                            ? 'text-amber-400'
                            : 'text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-amber-300'
                        }`}
                        title={isFav ? '取消收藏' : '收藏并置顶'}
                      >
                        <Star className={`w-3 h-3 ${isFav ? 'fill-amber-400' : ''}`} />
                      </button>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleQuickToggleGlobal(lb);
                        }}
                        className={`p-1 rounded transition-colors ${
                          lb.enabledGlobal
                            ? 'text-emerald-400 bg-emerald-500/15'
                            : 'text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-emerald-300 hover:bg-zinc-800'
                        }`}
                        title={lb.enabledGlobal ? '已全局启用（点击关闭）' : '设为全局启用'}
                      >
                        <Globe className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {/* Live Dynamic Binding Badges (auto-update when character/chat is renamed!) */}
                  <div className="flex flex-wrap items-center gap-1 mt-1">
                    {lb.enabledGlobal && (
                      <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300">
                        全局启用
                      </span>
                    )}
                    {meta?.boundCharacters.slice(0, 2).map((c) => (
                      <span
                        key={c.id}
                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 max-w-[160px] truncate"
                        title={`绑定角色卡：${c.name}`}
                      >
                        <Users className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{c.name}</span>
                      </span>
                    ))}
                    {(meta?.boundCharacters.length || 0) > 2 && (
                      <span className="text-[10px] text-indigo-400">+{(meta?.boundCharacters.length || 0) - 2} 角色</span>
                    )}
                    {meta?.boundPersonas.slice(0, 1).map((p) => (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 max-w-[140px] truncate"
                        title={`绑定用户人设：${p.name}`}
                      >
                        <UserCheck className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{p.name}</span>
                      </span>
                    ))}
                    {meta?.boundChats.slice(0, 1).map((ch) => (
                      <span
                        key={ch.id}
                        className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 max-w-[200px] truncate"
                        title={`所属对话：${ch.title}（${ch.characterName}）`}
                      >
                        <MessageSquare className="w-2.5 h-2.5 shrink-0" />
                        <span className="truncate">{ch.title}</span>
                      </span>
                    ))}
                    {meta?.isUnmounted && (
                      <span className="text-[10px] px-1.5 py-0 rounded bg-zinc-800/80 text-zinc-500">未挂载</span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
      )}

      {/* Right Entries Editor */}
      {showDetailPane && (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {isMobileLayout && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90">
            <button
              onClick={() => {
                if (isDirty && !window.confirm('当前世界书存在未保存的修改，确定放弃并返回吗？')) return;
                setMobilePage('list');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100"
            >
              ← 返回世界书库
            </button>
            <span className="text-xs font-semibold text-zinc-200 truncate">{selected?.name || '世界书详情'}</span>
            {selected && (
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-600 text-white text-xs font-medium shrink-0"
              >
                <Save className="w-3 h-3" /> {isDirty ? '保存*' : '保存'}
              </button>
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-4xl space-y-4">
          {/* 4-Layer Engine Config Bar */}
          {phase2Cfg && (
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowEngineCfg((v) => !v)}
                className="w-full flex items-center justify-between px-4 py-2.5 text-xs hover:bg-zinc-800/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Sliders className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="font-semibold text-zinc-200">四层世界书触发引擎设置</span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                    L3 语义: {phase2Cfg.lorebook.enableSemanticLayer ? '开' : '关'}
                  </span>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                    L4 AI审校: {phase2Cfg.lorebook.enableAiCurator ? '开' : '关'}
                  </span>
                </div>
                <span className="text-zinc-500">{showEngineCfg ? '收起' : '展开配置'}</span>
              </button>

              {showEngineCfg && (
                <div className="px-4 pb-3.5 pt-2 border-t border-zinc-800/80 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-lg px-3 py-2 cursor-pointer">
                      <div>
                        <div className="text-zinc-200 font-medium">Layer 3：语义宽泛触发层</div>
                        <div className="text-[11px] text-zinc-500">本地中英文双语相似度召回，无额外费用</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={phase2Cfg.lorebook.enableSemanticLayer}
                        onChange={(e) =>
                          setPhase2Cfg({
                            ...phase2Cfg,
                            lorebook: { ...phase2Cfg.lorebook, enableSemanticLayer: e.target.checked },
                          })
                        }
                        className="accent-sky-500"
                      />
                    </label>

                    <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-lg px-3 py-2 cursor-pointer">
                      <div>
                        <div className="text-zinc-200 font-medium">Layer 4：AI 目录审校与补全层</div>
                        <div className="text-[11px] text-zinc-500">用副手模型剔除误触发 + 补全漏触发</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={phase2Cfg.lorebook.enableAiCurator}
                        onChange={(e) =>
                          setPhase2Cfg({
                            ...phase2Cfg,
                            lorebook: { ...phase2Cfg.lorebook, enableAiCurator: e.target.checked },
                          })
                        }
                        className="accent-amber-500"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">
                        L3 语义触发阈值 ({phase2Cfg.lorebook.semanticThreshold})
                      </label>
                      <input
                        type="number"
                        step="0.02"
                        min="0.05"
                        max="0.6"
                        value={phase2Cfg.lorebook.semanticThreshold}
                        onChange={(e) =>
                          setPhase2Cfg({
                            ...phase2Cfg,
                            lorebook: { ...phase2Cfg.lorebook, semanticThreshold: Number(e.target.value) },
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">L3 最多召回条数</label>
                      <input
                        type="number"
                        min="1"
                        max="15"
                        value={phase2Cfg.lorebook.semanticTopK}
                        onChange={(e) =>
                          setPhase2Cfg({
                            ...phase2Cfg,
                            lorebook: { ...phase2Cfg.lorebook, semanticTopK: Number(e.target.value) },
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">API 失败自动重试次数</label>
                      <input
                        type="number"
                        min="0"
                        max="3"
                        value={phase2Cfg.lorebook.autoRetryCount}
                        onChange={(e) =>
                          setPhase2Cfg({
                            ...phase2Cfg,
                            lorebook: { ...phase2Cfg.lorebook, autoRetryCount: Number(e.target.value) },
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      onClick={handleSavePhase2}
                      className="px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                    >
                      保存引擎配置
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

        {!selected ? (
          <div className="py-24 flex items-center justify-center text-sm text-zinc-500">选择或导入一本世界书</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[220px]">
                <input
                  value={selected.name}
                  onChange={(e) => setSelected({ ...selected, name: e.target.value })}
                  placeholder="世界书名称..."
                  className="w-full text-base font-bold text-zinc-100 bg-transparent border-b border-zinc-800 focus:border-violet-500 focus:outline-none pb-0.5"
                />
                <div className="text-xs text-zinc-400 mt-1 flex flex-wrap items-center gap-2">
                  <span>
                    已生成目录简介：{selected.entries.filter((e) => e.summary?.trim()).length} / {selected.entries.length} 条
                  </span>
                  {(() => {
                    const meta = bindingMap.get(selected.id);
                    if (!meta) return null;
                    return (
                      <>
                        {meta.boundCharacters.map((c) => (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[11px]"
                          >
                            <Users className="w-3 h-3" /> 角色：{c.name}
                          </span>
                        ))}
                        {meta.boundPersonas.map((p) => (
                          <span
                            key={p.id}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[11px]"
                          >
                            <UserCheck className="w-3 h-3" /> 人设：{p.name}
                          </span>
                        ))}
                        {meta.boundChats.map((ch) => (
                          <span
                            key={ch.id}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px]"
                          >
                            <MessageSquare className="w-3 h-3" /> 对话：{ch.title}（{ch.characterName}）
                          </span>
                        ))}
                      </>
                    );
                  })()}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handleGenerateCatalog(false)}
                  disabled={generatingCatalog}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-xs disabled:opacity-50"
                  title="用副手模型为尚未有简介的条目自动生成目录摘要（供 L4 AI 审校使用）"
                >
                  <Sparkles className={`w-3.5 h-3.5 ${generatingCatalog ? 'animate-spin' : ''}`} />
                  {generatingCatalog ? '生成目录中...' : 'AI 生成简介目录'}
                </button>
                <button
                  onClick={() => setSelected({ ...selected, enabledGlobal: !selected.enabledGlobal })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs border ${
                    selected.enabledGlobal
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-zinc-900 border-zinc-700 text-zinc-400'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" /> {selected.enabledGlobal ? '已全局启用' : '设为全局启用'}
                </button>
                <button
                  onClick={handleAddEntry}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> 新增条目
                </button>
                <button
                  onClick={handleToggleCollapseAll}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="全部折叠/展开条目"
                >
                  <ChevronsUpDown className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleExportLorebook(selected)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="导出 ST 兼容世界书 JSON"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  onClick={handleSave}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> {isDirty ? '保存*' : '保存'}
                  {isDirty && (
                    <span className="text-[10px] px-1 rounded bg-white/20 text-violet-50">未保存</span>
                  )}
                </button>
                <button
                  onClick={async () => {
                    try {
                      const assets = await api.getLorebookLinkedAssets(selected.id);
                      setDeleteTarget({ id: selected.id, name: selected.name, assets });
                    } catch {
                      if (!window.confirm('确定删除这本世界书？')) return;
                      await api.deleteLorebook(selected.id);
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

            {/* Lorebook Tags Editor */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                <Tag className="w-3.5 h-3.5 text-violet-400" /> 世界书标签 (Tags)
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(selected.tags || []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-md bg-violet-500/15 border border-violet-500/30 text-violet-200"
                  >
                    #{t}
                    <button onClick={() => removeTagFromSelected(t)} className="hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTagsToSelected();
                    }
                  }}
                  placeholder="输入标签后按回车添加（如：奇幻, 现代, 状态栏）"
                  className="flex-1 min-w-[200px] bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>

            {/* Internal Entry Search & Filter Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={entrySearch}
                  onChange={(e) => setEntrySearch(e.target.value)}
                  placeholder="搜索内部条目标题、触发关键词或正文内容..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
                />
              </div>
              <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-800 rounded-xl p-1 text-xs">
                {[
                  { id: 'all', label: `全部 (${selected.entries.length})` },
                  { id: 'enabled', label: '仅已启用' },
                  { id: 'constant', label: '仅常驻' },
                ].map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setEntryFilter(f.id as any)}
                    className={`px-2.5 py-1 rounded-lg transition-colors ${
                      entryFilter === f.id ? 'bg-violet-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-zinc-500">匹配 {filteredEntries.length} 条</span>
            </div>

            <div className="space-y-2.5">
              {filteredEntries.slice(0, visibleEntries).map((entry) => {
                const isCollapsed = Boolean(collapsedEntries[entry.uid]);
                return (
                  <div key={entry.uid} className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <button
                          onClick={() =>
                            setCollapsedEntries((prev) => ({ ...prev, [entry.uid]: !isCollapsed }))
                          }
                          className="text-zinc-400 hover:text-zinc-100"
                        >
                          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                        <input
                          type="checkbox"
                          checked={entry.enabled}
                          onChange={(e) => updateEntry(entry.uid, { enabled: e.target.checked })}
                          className="accent-violet-500"
                        />
                        <span className="text-sm font-medium text-zinc-100 truncate">{entry.title}</span>
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <label className="flex items-center gap-1 text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={entry.constant}
                            onChange={(e) => updateEntry(entry.uid, { constant: e.target.checked })}
                            className="accent-emerald-500"
                          />
                          常驻
                        </label>
                        <select
                          value={entry.position}
                          onChange={(e) => updateEntry(entry.uid, { position: e.target.value as any })}
                          className="bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-zinc-300"
                        >
                          <option value="before_char">角色设定前</option>
                          <option value="after_char">动态注入区</option>
                          <option value="at_depth">按深度 @D</option>
                        </select>
                        {entry.position === 'at_depth' && (
                          <input
                            type="number"
                            value={entry.depth}
                            onChange={(e) => updateEntry(entry.uid, { depth: Number(e.target.value) })}
                            className="w-14 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-zinc-200"
                          />
                        )}
                        <button
                          onClick={() => handleDeleteEntry(entry.uid)}
                          className="p-1 text-zinc-500 hover:text-rose-400"
                          title="删除此条目"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {!isCollapsed && (
                      <>
                        <input
                          value={entry.summary || ''}
                          onChange={(e) => updateEntry(entry.uid, { summary: e.target.value })}
                          placeholder="目录简介（供 Layer 4 AI 审校快速识别，可点击上方「AI 生成简介目录」自动填充）"
                          className="w-full bg-zinc-950/80 border border-amber-500/20 rounded-lg px-2.5 py-1.5 text-xs text-amber-200/90 placeholder-zinc-500"
                        />
                        <input
                          value={entry.keys.join(', ')}
                          onChange={(e) =>
                            updateEntry(entry.uid, {
                              keys: e.target.value
                                .split(',')
                                .map((k) => k.trim())
                                .filter(Boolean),
                            })
                          }
                          placeholder="触发关键词（逗号分隔）"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-300"
                        />
                        <textarea
                          rows={3}
                          value={entry.content}
                          onChange={(e) => updateEntry(entry.uid, { content: e.target.value })}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
                        />
                      </>
                    )}
                  </div>
                );
              })}
              {filteredEntries.length > visibleEntries && (
                <div className="flex items-center justify-center gap-2 pt-2">
                  <button
                    onClick={() => setVisibleEntries((v) => v + 40)}
                    className="px-3.5 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
                  >
                    加载更多 (+40，剩余 {filteredEntries.length - visibleEntries} 条)
                  </button>
                  <button
                    onClick={() => setVisibleEntries(filteredEntries.length)}
                    className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-xs text-zinc-400 border border-zinc-800"
                  >
                    显示全部 ({filteredEntries.length})
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        </div>
        </div>
      </div>
      )}

      {showTagPicker && (
        <TagPickerModal
          mode="filter"
          title="筛选世界书标签"
          allTags={allTags}
          includedTags={includedTags}
          excludedTags={excludedTags}
          matchMode={tagMatchMode}
          onlyUntagged={onlyUntagged}
          onChangeFilter={(next) => {
            setIncludedTags(next.includedTags);
            setExcludedTags(next.excludedTags);
            setTagMatchMode(next.matchMode);
            setOnlyUntagged(next.onlyUntagged);
          }}
          onClose={() => setShowTagPicker(false)}
        />
      )}

      {deleteTarget && (
        <DeleteWithAssetsModal
          entityLabel="世界书"
          entityName={deleteTarget.name}
          assets={deleteTarget.assets}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async (payload) => {
            setDeleting(true);
            try {
              await api.deleteLorebook(deleteTarget.id, payload);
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
