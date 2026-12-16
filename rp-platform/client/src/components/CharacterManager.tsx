import React, { useMemo, useState } from 'react';
import {
  Upload,
  Plus,
  MessageSquare,
  Trash2,
  Save,
  Search,
  Tag,
  X,
  Copy,
  Download,
  Image,
  CheckSquare,
  Square,
  Filter,
  RefreshCw,
} from 'lucide-react';
import type { CharacterCard, Lorebook } from '../types';
import { api } from '../api';
import { LorebookBinder } from './LorebookBinder';
import { DeleteWithAssetsModal, type LinkedAssetsData } from './DeleteWithAssetsModal';
import { UpdateCharacterModal } from './UpdateCharacterModal';

interface Props {
  characters: CharacterCard[];
  lorebooks: Lorebook[];
  onRefresh: () => void;
  onStartChat: (characterId: string, greetingIndex?: number) => void;
}

function parseTagInput(raw: string): string[] {
  return raw
    .split(/[,，;\s]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);
}

export const CharacterManager: React.FC<Props> = ({ characters, lorebooks, onRefresh, onStartChat }) => {
  const [selected, setSelected] = useState<CharacterCard | null>(characters[0] || null);
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const savedSnapshot = selected ? characters.find((c) => c.id === selected.id) : null;
  const isDirty = Boolean(selected && savedSnapshot && JSON.stringify(selected) !== JSON.stringify(savedSnapshot));

  const selectCharacterSafely = (c: CharacterCard) => {
    if (selected?.id === c.id) return;
    if (isDirty && !window.confirm('当前角色卡存在未保存的修改，确定放弃并切换吗？')) return;
    setSelected(c);
  };

  // Search, sort & multi-tag filtering
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'updated' | 'name'>('updated');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'AND' | 'OR'>('AND');
  const [onlyUntagged, setOnlyUntagged] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Single-card tag input
  const [tagInput, setTagInput] = useState('');

  // Batch tagging mode
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchTagInput, setBatchTagInput] = useState('');

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of characters) {
      for (const t of c.tags || []) {
        const clean = t.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [characters]);

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = characters.filter((c) => {
      const cardTags = c.tags || [];
      if (onlyUntagged && cardTags.length > 0) return false;
      if (!onlyUntagged && selectedTags.length > 0) {
        if (tagMatchMode === 'AND') {
          if (!selectedTags.every((t) => cardTags.includes(t))) return false;
        } else {
          if (!selectedTags.some((t) => cardTags.includes(t))) return false;
        }
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        cardTags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return sortBy === 'name' ? [...list].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')) : list;
  }, [characters, search, selectedTags, tagMatchMode, onlyUntagged, sortBy]);

  const toggleFilterTag = (tag: string) => {
    setOnlyUntagged(false);
    setSelectedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleImport = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    setStatusMsg(null);
    try {
      let last: CharacterCard | null = null;
      for (const file of Array.from(files)) {
        last = await api.importCharacter(file);
      }
      onRefresh();
      if (last) setSelected(last);
      setStatusMsg(`成功导入 ${files.length} 张角色卡（若内含世界书已自动导入并绑定）`);
    } catch (e: any) {
      setStatusMsg(`导入失败: ${e.message}`);
    } finally {
      setImporting(false);
    }
  };

  const handleCreate = async () => {
    const created = await api.createCharacter({
      name: '新角色',
      description: '',
      firstMes: '你好，很高兴见到你。',
    });
    onRefresh();
    setSelected(created);
  };

  const handleSave = async () => {
    if (!selected) return;
    const updated = await api.updateCharacter(selected.id, selected);
    setSelected(updated);
    onRefresh();
    setStatusMsg('角色卡已保存');
  };

  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string; assets: LinkedAssetsData } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [updateTarget, setUpdateTarget] = useState<{
    card: CharacterCard;
    boundLorebooks: Array<{ id: string; name: string; entryCount: number; sharedWithOtherCount: number }>;
  } | null>(null);

  const handleDelete = async (id: string) => {
    const targetCard = characters.find((c) => c.id === id) || (selected?.id === id ? selected : null);
    if (!targetCard) return;
    try {
      const assets = await api.getCharacterLinkedAssets(id);
      setDeleteTarget({ id, name: targetCard.name, assets });
    } catch {
      if (!window.confirm('确定删除这张角色卡？')) return;
      await api.deleteCharacter(id);
      if (selected?.id === id) setSelected(null);
      onRefresh();
    }
  };

  const handleOpenUpdateModal = async (card: CharacterCard) => {
    try {
      const assets = await api.getCharacterLinkedAssets(card.id);
      setUpdateTarget({ card, boundLorebooks: assets.lorebooks || [] });
    } catch {
      setUpdateTarget({ card, boundLorebooks: [] });
    }
  };

  const handleDuplicate = async (id: string) => {
    const dup = await api.duplicateCharacter(id);
    onRefresh();
    setSelected(dup);
    setStatusMsg(`已复制角色卡「${dup.name}」`);
  };

  const handleExportJson = (c: CharacterCard) => {
    const v2 = {
      spec: 'chara_card_v2',
      spec_version: '2.0',
      data: {
        name: c.name,
        description: c.description,
        personality: c.personality,
        scenario: c.scenario,
        first_mes: c.firstMes,
        alternate_greetings: c.alternateGreetings,
        mes_example: c.mesExample,
        system_prompt: c.systemPrompt,
        post_history_instructions: c.postHistoryInstructions,
        creator_notes: c.creatorNotes,
        tags: c.tags,
      },
    };
    const blob = new Blob([JSON.stringify(v2, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${c.name}.json`;
    a.click();
  };

  const handleAvatarChange = async (id: string, file: File | undefined) => {
    if (!file) return;
    const updated = await api.uploadCharacterAvatar(id, file);
    setSelected(updated);
    onRefresh();
    setStatusMsg('角色头像已更新');
  };

  // Single card multi-tag add (immediately saves or updates local state)
  const addTagsToSelected = async (raw?: string) => {
    if (!selected) return;
    const incoming = parseTagInput(raw !== undefined ? raw : tagInput);
    if (incoming.length === 0) return;
    const merged = Array.from(new Set([...(selected.tags || []), ...incoming]));
    const updated = await api.updateCharacter(selected.id, { tags: merged });
    setSelected(updated);
    onRefresh();
    if (raw === undefined) setTagInput('');
    setStatusMsg(`已添加 ${incoming.length} 个标签并自动保存`);
  };

  const toggleTagOnSelected = async (tag: string) => {
    if (!selected) return;
    const current = selected.tags || [];
    const next = current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag];
    const updated = await api.updateCharacter(selected.id, { tags: next });
    setSelected(updated);
    onRefresh();
  };

  // Batch tagging actions
  const toggleBatchSelect = (id: string) => {
    setBatchSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectAllFiltered = () => {
    const ids = filteredCharacters.map((c) => c.id);
    const allSelected = ids.length > 0 && ids.every((id) => batchSelectedIds.includes(id));
    if (allSelected) {
      setBatchSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setBatchSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const handleBatchTags = async (action: 'add' | 'remove') => {
    const tags = parseTagInput(batchTagInput);
    if (batchSelectedIds.length === 0 || tags.length === 0) return;
    const res = await api.batchUpdateCharacterTags({
      characterIds: batchSelectedIds,
      addTags: action === 'add' ? tags : [],
      removeTags: action === 'remove' ? tags : [],
    });
    setBatchTagInput('');
    onRefresh();
    if (selected && batchSelectedIds.includes(selected.id)) {
      const nextTags =
        action === 'add'
          ? Array.from(new Set([...(selected.tags || []), ...tags]))
          : (selected.tags || []).filter((t) => !tags.includes(t));
      setSelected({ ...selected, tags: nextTags });
    }
    setStatusMsg(
      action === 'add'
        ? `已为 ${res.updatedCount} 张角色卡批量添加标签：${tags.map((t) => `#${t}`).join(' ')}`
        : `已从 ${res.updatedCount} 张角色卡批量移除标签：${tags.map((t) => `#${t}`).join(' ')}`
    );
  };

  return (
    <div className="h-full flex flex-col lg:flex-row bg-zinc-950">
      {/* Left list */}
      <div className="w-full lg:w-96 max-h-[38dvh] lg:max-h-none shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 p-4 flex flex-col gap-3 overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-100">
            角色卡库 ({filteredCharacters.length}/{characters.length})
          </h2>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => {
                setBatchMode((v) => !v);
                setBatchSelectedIds([]);
              }}
              className={`text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-lg border transition-colors ${
                batchMode
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-300'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" /> {batchMode ? '退出批量' : '批量打标签'}
            </button>
            <button
              onClick={handleCreate}
              className="text-xs flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            >
              <Plus className="w-3.5 h-3.5" /> 新建
            </button>
          </div>
        </div>

        {/* Batch Tagging Toolbar */}
        {batchMode && (
          <div className="bg-indigo-950/40 border border-indigo-500/40 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-indigo-200 font-medium">已勾选 {batchSelectedIds.length} 张角色卡</span>
              <button onClick={selectAllFiltered} className="text-indigo-300 hover:text-white underline">
                全选/取消当前列表
              </button>
            </div>
            <input
              value={batchTagInput}
              onChange={(e) => setBatchTagInput(e.target.value)}
              placeholder="输入多个标签（用空格或逗号隔开，如：奇幻 病娇 剧情）"
              className="w-full bg-zinc-950 border border-indigo-500/30 rounded-lg px-2.5 py-1.5 text-xs text-zinc-100 focus:outline-none focus:border-indigo-400"
            />
            {allTags.length > 0 && (
              <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                {allTags.slice(0, 12).map(([t]) => (
                  <button
                    key={t}
                    onClick={() =>
                      setBatchTagInput((prev) => {
                        const existing = parseTagInput(prev);
                        if (existing.includes(t)) return prev;
                        return prev.trim() ? `${prev.trim()} ${t}` : t;
                      })
                    }
                    className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300"
                  >
                    +#{t}
                  </button>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button
                onClick={() => handleBatchTags('add')}
                disabled={batchSelectedIds.length === 0 || !batchTagInput.trim()}
                className="flex-1 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium"
              >
                批量添加标签
              </button>
              <button
                onClick={() => handleBatchTags('remove')}
                disabled={batchSelectedIds.length === 0 || !batchTagInput.trim()}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-rose-950/70 hover:text-rose-200 disabled:opacity-40 text-zinc-300 text-xs"
              >
                批量移除
              </button>
            </div>
          </div>
        )}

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
          className={`flex flex-col items-center justify-center gap-1 p-3 border-2 border-dashed rounded-xl cursor-pointer transition-colors ${
            dragging ? 'border-indigo-400 bg-indigo-950/40' : 'border-zinc-700 hover:border-indigo-500 bg-zinc-900/50'
          }`}
        >
          <Upload className="w-4 h-4 text-indigo-400" />
          <span className="text-xs text-zinc-200 font-medium">
            {importing ? '正在解析角色卡...' : '拖拽或点击导入 ST PNG / JSON'}
          </span>
          <input
            type="file"
            accept=".png,.json"
            multiple
            className="hidden"
            onChange={(e) => handleImport(e.target.files)}
          />
        </label>

        {/* Search & Sort */}
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索角色名、设定或标签..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-3 py-2 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="bg-zinc-900 border border-zinc-800 rounded-xl px-2 text-[11px] text-zinc-300"
            title="排序方式"
          >
            <option value="updated">最新</option>
            <option value="name">名称</option>
          </select>
        </div>

        {/* Multi-Tag Filter Panel */}
        <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="flex items-center gap-1 text-zinc-400 font-medium">
              <Filter className="w-3 h-3 text-indigo-400" /> 标签筛选（可多选）
            </span>
            <div className="flex items-center gap-1">
              {selectedTags.length > 1 && (
                <button
                  onClick={() => setTagMatchMode((m) => (m === 'AND' ? 'OR' : 'AND'))}
                  className="px-1.5 py-0.5 rounded bg-zinc-800 text-indigo-300 border border-zinc-700"
                  title="切换多标签匹配逻辑"
                >
                  {tagMatchMode === 'AND' ? '同时满足(AND)' : '满足任一(OR)'}
                </button>
              )}
              <button
                onClick={() => {
                  setOnlyUntagged((v) => !v);
                  setSelectedTags([]);
                }}
                className={`px-1.5 py-0.5 rounded border ${
                  onlyUntagged
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                无标签
              </button>
              {(selectedTags.length > 0 || onlyUntagged) && (
                <button
                  onClick={() => {
                    setSelectedTags([]);
                    setOnlyUntagged(false);
                  }}
                  className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300"
                >
                  清空
                </button>
              )}
            </div>
          </div>

          {allTags.length === 0 ? (
            <div className="text-[11px] text-zinc-500">暂无标签，可在右侧为角色卡添加标签</div>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
              {allTags.map(([tag, count]) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleFilterTag(tag)}
                    className={`text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                      active
                        ? 'bg-indigo-600 border-indigo-500 text-white'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    #{tag} <span className="opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {statusMsg && (
          <div className="text-xs px-3 py-2 rounded-lg bg-indigo-950/60 border border-indigo-500/30 text-indigo-200">
            {statusMsg}
          </div>
        )}

        <div className="space-y-2 flex-1 overflow-y-auto">
          {filteredCharacters.map((c) => {
            const isChecked = batchSelectedIds.includes(c.id);
            return (
              <div
                key={c.id}
                onClick={() => (batchMode ? toggleBatchSelect(c.id) : selectCharacterSafely(c))}
                className={`flex items-center gap-3 p-2.5 rounded-xl cursor-pointer border transition-colors ${
                  batchMode && isChecked
                    ? 'bg-indigo-600/20 border-indigo-500/50'
                    : selected?.id === c.id
                    ? 'bg-indigo-600/15 border-indigo-500/40'
                    : 'bg-zinc-900/50 border-zinc-800/80 hover:bg-zinc-900'
                }`}
              >
                {batchMode && (
                  <div className="text-indigo-400 shrink-0">
                    {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-zinc-600" />}
                  </div>
                )}
                {c.avatarPath ? (
                  <img src={c.avatarPath} alt={c.name} className="w-11 h-11 rounded-lg object-cover shrink-0" />
                ) : (
                  <div className="w-11 h-11 rounded-lg bg-zinc-800 flex items-center justify-center text-sm font-bold text-zinc-300 shrink-0">
                    {c.name.slice(0, 1)}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-zinc-100 truncate">{c.name}</div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {c.specVersion.toUpperCase()} · {c.alternateGreetings.length + 1} 开场白
                  </div>
                  {(c.tags || []).length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {c.tags.slice(0, 4).map((t) => (
                        <span key={t} className="text-[10px] px-1.5 py-0.2 rounded bg-zinc-800 text-zinc-300">
                          #{t}
                        </span>
                      ))}
                      {c.tags.length > 4 && (
                        <span className="text-[10px] text-zinc-500">+{c.tags.length - 4}</span>
                      )}
                    </div>
                  )}
                </div>
                {!batchMode && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onStartChat(c.id);
                    }}
                    className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white shrink-0"
                    title="开始新对话"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Right editor */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {!selected ? (
          <div className="h-full flex items-center justify-center text-sm text-zinc-500">
            在左侧选择或导入一张 SillyTavern 角色卡
          </div>
        ) : (
          <div className="max-w-3xl space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <label className="relative group cursor-pointer" title="点击更换头像">
                  {selected.avatarPath ? (
                    <img
                      src={selected.avatarPath}
                      alt={selected.name}
                      className="w-14 h-14 rounded-xl object-cover border border-zinc-700"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-400">
                      <Image className="w-5 h-5" />
                    </div>
                  )}
                  <span className="absolute inset-0 rounded-xl bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-[10px] text-white transition-opacity">
                    换头像
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleAvatarChange(selected.id, e.target.files?.[0])}
                  />
                </label>
                <div>
                  <input
                    value={selected.name}
                    onChange={(e) => setSelected({ ...selected, name: e.target.value })}
                    className="text-lg font-bold bg-transparent border-b border-transparent focus:border-indigo-500 focus:outline-none text-zinc-100"
                  />
                  <div className="text-xs text-zinc-400 mt-0.5">
                    格式: {selected.specVersion.toUpperCase()} · 已绑定 {(selected.linkedLorebookIds || []).length} 本世界书
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => onStartChat(selected.id)}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                >
                  <MessageSquare className="w-3.5 h-3.5" /> 开始新对话
                </button>
                <button
                  onClick={handleSave}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> {isDirty ? '保存*' : '保存'}
                  {isDirty && <span className="text-[10px] px-1 rounded bg-white/20 text-indigo-50">未保存</span>}
                </button>
                <button
                  onClick={() => handleOpenUpdateModal(selected)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/40 text-violet-200 text-xs font-medium"
                  title="上传新版角色卡（保留全部历史对话，可选替换或保留原世界书）"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 更新角色卡
                </button>
                <button
                  onClick={() => handleDuplicate(selected.id)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="复制角色卡"
                >
                  <Copy className="w-4 h-4" />
                </button>
                <a
                  href={`/api/characters/${selected.id}/export-png`}
                  className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-300 text-xs"
                  title="打包导出标准 SillyTavern V2 PNG 角色卡"
                >
                  <Download className="w-3.5 h-3.5" /> 导出 PNG 卡
                </a>
                <button
                  onClick={() => handleExportJson(selected)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="导出为 ST V2 JSON"
                >
                  <Download className="w-4 h-4" />
                </button>
                <button
                  onClick={() => handleDelete(selected.id)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 text-zinc-400 hover:text-rose-400"
                  title="删除角色卡"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Enhanced Character Tags Editor (Batch add + Quick pick existing tags) */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="flex items-center gap-1.5 font-medium text-zinc-300">
                  <Tag className="w-3.5 h-3.5 text-indigo-400" /> 角色标签（一次可输入多个，空格/逗号隔开，即时保存）
                </span>
                <span className="text-[11px] text-zinc-500">共 {(selected.tags || []).length} 个</span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(selected.tags || []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-md bg-indigo-500/20 border border-indigo-500/40 text-indigo-200"
                  >
                    #{t}
                    <button onClick={() => toggleTagOnSelected(t)} className="hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addTagsToSelected();
                    }
                  }}
                  placeholder="一次添加多个标签（例：都市 异能 傲娇），按回车或点添加"
                  className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                />
                <button
                  onClick={() => addTagsToSelected()}
                  disabled={!tagInput.trim()}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium"
                >
                  添加
                </button>
              </div>

              {/* Quick-pick pool from existing library tags */}
              {allTags.length > 0 && (
                <div className="pt-1.5 border-t border-zinc-800/70">
                  <div className="text-[11px] text-zinc-500 mb-1.5">快速点选已有标签：</div>
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                    {allTags.map(([t]) => {
                      const has = (selected.tags || []).includes(t);
                      return (
                        <button
                          key={t}
                          onClick={() => toggleTagOnSelected(t)}
                          className={`text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                            has
                              ? 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {has ? '✓ ' : '+ '}#{t}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Character Lorebook Binder */}
            <LorebookBinder
              title="绑定到此角色卡的世界书"
              lorebooks={lorebooks}
              selectedIds={selected.linkedLorebookIds || []}
              onChange={(nextIds) =>
                setSelected({
                  ...selected,
                  linkedLorebookIds: nextIds,
                  linkedLorebookId: nextIds[0] || null,
                })
              }
            />

            {/* Character Anti-Slop Whitelist */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3 space-y-1.5">
              <label className="text-xs text-zinc-400 block">
                角色专属口癖白名单（动态杀八股将豁免这些词，防止误杀角色灵魂口癖，逗号/空格隔开）
              </label>
              <input
                value={(selected.antiSlopWhitelist || []).join(', ')}
                onChange={(e) =>
                  setSelected({
                    ...selected,
                    antiSlopWhitelist: parseTagInput(e.target.value),
                  })
                }
                placeholder="例如：ですわ, 呢, 嘛, 呵呵"
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs text-zinc-400 block mb-1">角色设定 (Description)</label>
                <textarea
                  rows={8}
                  value={selected.description}
                  onChange={(e) => setSelected({ ...selected, description: e.target.value })}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">性格摘要 (Personality)</label>
                  <textarea
                    rows={4}
                    value={selected.personality}
                    onChange={(e) => setSelected({ ...selected, personality: e.target.value })}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-xs text-zinc-400 block mb-1">背景场景 (Scenario)</label>
                  <textarea
                    rows={4}
                    value={selected.scenario}
                    onChange={(e) => setSelected({ ...selected, scenario: e.target.value })}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-zinc-400 block mb-1">
                  主开场白 (First Message) — 另有 {selected.alternateGreetings.length} 个备用开场白（开聊后可直接左右 Swipe 切换）
                </label>
                <textarea
                  rows={5}
                  value={selected.firstMes}
                  onChange={(e) => setSelected({ ...selected, firstMes: e.target.value })}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="text-xs text-zinc-400 block mb-1">对话示例 (mes_example)</label>
                <textarea
                  rows={4}
                  value={selected.mesExample}
                  onChange={(e) => setSelected({ ...selected, mesExample: e.target.value })}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-zinc-200 focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {deleteTarget && (
        <DeleteWithAssetsModal
          entityLabel="角色卡"
          entityName={deleteTarget.name}
          assets={deleteTarget.assets}
          deleting={deleting}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={async (payload) => {
            setDeleting(true);
            try {
              await api.deleteCharacter(deleteTarget.id, payload);
              if (selected?.id === deleteTarget.id) setSelected(null);
              setDeleteTarget(null);
              onRefresh();
            } finally {
              setDeleting(false);
            }
          }}
        />
      )}

      {updateTarget && (
        <UpdateCharacterModal
          character={updateTarget.card}
          boundLorebooks={updateTarget.boundLorebooks}
          onCancel={() => setUpdateTarget(null)}
          onUpdated={async (summary) => {
            setUpdateTarget(null);
            setStatusMsg(summary);
            const refreshed = await api.listCharacters();
            const updatedCard = refreshed.find((c) => c.id === updateTarget.card.id) || null;
            if (updatedCard) setSelected(updatedCard);
            onRefresh();
          }}
        />
      )}
    </div>
  );
};
