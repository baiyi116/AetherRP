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
  Star,
  LayoutList,
  LayoutGrid,
  Sparkles,
  Wand2,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  GitBranch,
  History,
  FileText,
  AlertCircle,
  Loader2,
  Minus,
} from 'lucide-react';
import type { CharacterCard, CharacterCardMeta, ChatSession, Lorebook } from '../types';
import { api } from '../api';
import { LorebookBinder } from './LorebookBinder';
import { DeleteWithAssetsModal, type LinkedAssetsData } from './DeleteWithAssetsModal';
import { UpdateCharacterModal } from './UpdateCharacterModal';
import { TagPickerModal } from './TagPickerModal';
import { TagCleanupModal } from './TagCleanupModal';
import {
  FAVORITE_TAG,
  isFavoriteCard,
  sortTagsWithFavoriteFirst,
  sortTagCountsWithFavoriteFirst,
  findSimilarExistingTags,
  type SimilarTagMatch,
  type RedundantTagItem,
} from '../utils/tagIntelligence';

interface Props {
  characters: CharacterCard[];
  chats: ChatSession[];
  lorebooks: Lorebook[];
  isMobileLayout?: boolean;
  onRefresh: () => void;
  onStartChat: (characterId: string, greetingIndex?: number) => void;
  onOpenChat: (chatId: string) => void;
}

function parseTagInput(raw: string): string[] {
  return raw
    .split(/[,，;\s]+/)
    .map((t) => t.replace(/^#/, '').trim())
    .filter(Boolean);
}

interface PendingTagConflict {
  inputTag: string;
  matches: SimilarTagMatch[];
}

export const CharacterManager: React.FC<Props> = ({
  characters,
  chats,
  lorebooks,
  isMobileLayout = false,
  onRefresh,
  onStartChat,
  onOpenChat,
}) => {
  const [selected, setSelected] = useState<CharacterCard | null>(characters[0] || null);
  const [mobilePage, setMobilePage] = useState<'list' | 'detail'>('list');
  const [importing, setImporting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const savedSnapshot = selected ? characters.find((c) => c.id === selected.id) : null;
  const isDirty = Boolean(selected && savedSnapshot && JSON.stringify(selected) !== JSON.stringify(savedSnapshot));

  const selectCharacterSafely = (c: CharacterCard) => {
    if (selected?.id === c.id) {
      if (isMobileLayout) setMobilePage('detail');
      return;
    }
    if (isDirty && !window.confirm('当前角色卡存在未保存的修改，确定放弃并切换吗？')) return;
    setSelected(c);
    setPendingConflicts([]);
    setAiSuggestions(null);
    if (isMobileLayout) setMobilePage('detail');
  };

  // View mode (detailed horizontal list vs compact cover grid)
  const [viewMode, setViewMode] = useState<'list' | 'grid'>(() => {
    try {
      return localStorage.getItem('aetherrp_char_view_mode') === 'grid' ? 'grid' : 'list';
    } catch {
      return 'list';
    }
  });
  const toggleViewMode = (mode: 'list' | 'grid') => {
    setViewMode(mode);
    try {
      localStorage.setItem('aetherrp_char_view_mode', mode);
    } catch {
      // ignore
    }
  };

  // Search, sort & multi-tag include/exclude filtering
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent_chat' | 'updated' | 'name'>('recent_chat');
  const [includedTags, setIncludedTags] = useState<string[]>([]);
  const [excludedTags, setExcludedTags] = useState<string[]>([]);
  const [tagMatchMode, setTagMatchMode] = useState<'AND' | 'OR'>('AND');
  const [onlyUntagged, setOnlyUntagged] = useState(false);
  const [dragging, setDragging] = useState(false);

  // Modals
  const [tagPickerMode, setTagPickerMode] = useState<null | 'filter' | 'single' | 'batch'>(null);
  const [showCleanupModal, setShowCleanupModal] = useState(false);

  // Single-card tag input & similar-tag conflict prompt
  const [tagInput, setTagInput] = useState('');
  const [pendingConflicts, setPendingConflicts] = useState<PendingTagConflict[]>([]);

  // On-demand AI tag suggestion
  const [aiSuggestLoading, setAiSuggestLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<
    Array<{ tag: string; isExisting: boolean; alreadyOnCard: boolean; reason: string; checked: boolean }> | null
  >(null);

  // Collapsible sections in right editor
  const [showCardMeta, setShowCardMeta] = useState(false);
  const [showCharChats, setShowCharChats] = useState(false);

  // Batch tagging mode
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelectedIds, setBatchSelectedIds] = useState<string[]>([]);
  const [batchTagInput, setBatchTagInput] = useState('');

  // Map chats per character (sorted by updatedAt DESC)
  const chatsByCharacter = useMemo(() => {
    const map = new Map<string, ChatSession[]>();
    for (const ch of chats) {
      const list = map.get(ch.characterId) || [];
      list.push(ch);
      map.set(ch.characterId, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    }
    return map;
  }, [chats]);

  // Continue latest chat if one exists, otherwise start a new chat
  const handleEnterChat = (characterId: string) => {
    const charChats = chatsByCharacter.get(characterId);
    if (charChats && charChats.length > 0) {
      onOpenChat(charChats[0].id);
    } else {
      onStartChat(characterId);
    }
  };

  // All tags with `收藏` always pinned first
  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of characters) {
      for (const t of c.tags || []) {
        const clean = t.trim();
        if (clean) counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return sortTagCountsWithFavoriteFirst(Array.from(counts.entries()), 'count');
  }, [characters]);

  const allTagNames = useMemo(() => allTags.map(([t]) => t), [allTags]);

  const filteredCharacters = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = characters.filter((c) => {
      const cardTags = c.tags || [];
      if (onlyUntagged && cardTags.length > 0) return false;
      if (!onlyUntagged) {
        if (excludedTags.length > 0 && excludedTags.some((t) => cardTags.includes(t))) return false;
        if (includedTags.length > 0) {
          if (tagMatchMode === 'AND') {
            if (!includedTags.every((t) => cardTags.includes(t))) return false;
          } else {
            if (!includedTags.some((t) => cardTags.includes(t))) return false;
          }
        }
      }
      if (!q) return true;
      const meta = c.cardMeta || {};
      const metaMatch =
        (meta.author || '').toLowerCase().includes(q) ||
        (meta.notes || '').toLowerCase().includes(q) ||
        (meta.sourceUrl || '').toLowerCase().includes(q) ||
        (meta.customFields || []).some(
          (f) => f.key.toLowerCase().includes(q) || f.value.toLowerCase().includes(q)
        );
      return (
        c.name.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        cardTags.some((t) => t.toLowerCase().includes(q)) ||
        metaMatch
      );
    });

    return [...list].sort((a, b) => {
      // `收藏` always pinned to top!
      const favDiff = Number(isFavoriteCard(b)) - Number(isFavoriteCard(a));
      if (favDiff !== 0) return favDiff;

      if (sortBy === 'name') return a.name.localeCompare(b.name, 'zh-CN');
      if (sortBy === 'recent_chat') {
        const aLast = chatsByCharacter.get(a.id)?.[0]?.updatedAt || '';
        const bLast = chatsByCharacter.get(b.id)?.[0]?.updatedAt || '';
        if (aLast !== bLast) return bLast.localeCompare(aLast);
      }
      return (b.updatedAt || '').localeCompare(a.updatedAt || '');
    });
  }, [characters, search, includedTags, excludedTags, tagMatchMode, onlyUntagged, sortBy, chatsByCharacter]);

  const toggleQuickFilterTag = (tag: string) => {
    setOnlyUntagged(false);
    setExcludedTags((prev) => prev.filter((t) => t !== tag));
    setIncludedTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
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
    const normalized = { ...selected, tags: sortTagsWithFavoriteFirst(selected.tags || []) };
    const updated = await api.updateCharacter(selected.id, normalized);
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

  const handleAvatarChange = async (id: string, file: File | undefined) => {
    if (!file) return;
    const updated = await api.uploadCharacterAvatar(id, file);
    setSelected(updated);
    onRefresh();
    setStatusMsg('角色头像已更新');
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
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.name || 'character'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Toggle favorite (`收藏`) directly on any character
  const handleToggleFavorite = async (card: CharacterCard) => {
    const cur = card.tags || [];
    const next = cur.includes(FAVORITE_TAG)
      ? cur.filter((t) => t !== FAVORITE_TAG)
      : sortTagsWithFavoriteFirst([FAVORITE_TAG, ...cur]);
    const updated = await api.updateCharacter(card.id, { tags: next });
    if (selected?.id === card.id) setSelected(updated);
    onRefresh();
  };

  // Single-card tag mutations with similar-tag detection
  const commitTagsToSelected = async (tagsToAdd: string[]) => {
    if (!selected || tagsToAdd.length === 0) return;
    const merged = sortTagsWithFavoriteFirst([...(selected.tags || []), ...tagsToAdd]);
    const updated = await api.updateCharacter(selected.id, { tags: merged });
    setSelected(updated);
    onRefresh();
  };

  const addTagsToSelected = async (raw?: string) => {
    if (!selected) return;
    const newTags = parseTagInput(raw ?? tagInput);
    if (newTags.length === 0) return;

    const cleanImmediate: string[] = [];
    const conflicts: PendingTagConflict[] = [];

    for (const t of newTags) {
      if ((selected.tags || []).includes(t)) continue;
      if (allTagNames.includes(t)) {
        cleanImmediate.push(t);
        continue;
      }
      const similar = findSimilarExistingTags(t, allTagNames);
      if (similar.length > 0) {
        conflicts.push({ inputTag: t, matches: similar });
      } else {
        cleanImmediate.push(t);
      }
    }

    if (cleanImmediate.length > 0) {
      await commitTagsToSelected(cleanImmediate);
      setStatusMsg(`已添加标签：${cleanImmediate.map((t) => `#${t}`).join(' ')}`);
    }
    if (conflicts.length > 0) {
      setPendingConflicts((prev) => [...prev, ...conflicts]);
    }
    if (raw === undefined) setTagInput('');
  };

  const resolveConflict = async (conflict: PendingTagConflict, chosenTag: string) => {
    setPendingConflicts((prev) => prev.filter((c) => c.inputTag !== conflict.inputTag));
    await commitTagsToSelected([chosenTag]);
    setStatusMsg(`已添加标签：#${chosenTag}`);
  };

  const toggleTagOnSelected = async (tag: string) => {
    if (!selected) return;
    const current = selected.tags || [];
    const next = current.includes(tag)
      ? current.filter((t) => t !== tag)
      : sortTagsWithFavoriteFirst([...current, tag]);
    const updated = await api.updateCharacter(selected.id, { tags: next });
    setSelected(updated);
    onRefresh();
  };

  const handleApplySelectedTagsFromPicker = async (nextTags: string[]) => {
    if (!selected) return;
    const updated = await api.updateCharacter(selected.id, { tags: sortTagsWithFavoriteFirst(nextTags) });
    setSelected(updated);
    onRefresh();
    setStatusMsg('已更新角色标签');
  };

  // On-demand AI tag suggestion
  const handleRunAiSuggestTags = async () => {
    if (!selected || aiSuggestLoading) return;
    setAiSuggestLoading(true);
    setStatusMsg(null);
    try {
      const res = await api.suggestCharacterTags(selected.id);
      setAiSuggestions(
        res.suggestions.map((s) => ({
          ...s,
          checked: !s.alreadyOnCard,
        }))
      );
    } catch (e: any) {
      setStatusMsg(`AI 标签分析失败: ${e.message}`);
    } finally {
      setAiSuggestLoading(false);
    }
  };

  const handleApplyAiSuggestions = async () => {
    if (!selected || !aiSuggestions) return;
    const picked = aiSuggestions.filter((s) => s.checked && !s.alreadyOnCard).map((s) => s.tag);
    if (picked.length > 0) {
      await commitTagsToSelected(picked);
      setStatusMsg(`已应用 AI 推荐标签：${picked.map((t) => `#${t}`).join(' ')}`);
    }
    setAiSuggestions(null);
  };

  // Zero-LLM redundant tag cleanup handler
  const handleApplyCleanup = async (items: RedundantTagItem[]) => {
    const byChar = new Map<string, RedundantTagItem[]>();
    for (const item of items) {
      const list = byChar.get(item.characterId) || [];
      list.push(item);
      byChar.set(item.characterId, list);
    }
    let updatedCount = 0;
    for (const [charId, charItems] of byChar.entries()) {
      const card = characters.find((c) => c.id === charId);
      if (!card) continue;
      const removeSet = new Set(charItems.map((x) => x.tag));
      const addList = charItems
        .filter((x) => x.action === 'merge' && x.mergeTarget)
        .map((x) => x.mergeTarget as string);
      const nextTags = sortTagsWithFavoriteFirst([
        ...(card.tags || []).filter((t) => !removeSet.has(t)),
        ...addList,
      ]);
      const updated = await api.updateCharacter(charId, { tags: nextTags });
      if (selected?.id === charId) setSelected(updated);
      updatedCount++;
    }
    onRefresh();
    setStatusMsg(`已完成本地标签整理：共处理 ${items.length} 条冗余标签（涉及 ${updatedCount} 张角色卡）`);
  };

  // Card metadata helpers
  const updateCardMeta = (patch: Partial<CharacterCardMeta>) => {
    if (!selected) return;
    setSelected({
      ...selected,
      cardMeta: { ...(selected.cardMeta || {}), ...patch },
    });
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

  const handleBatchTags = async (action: 'add' | 'remove', overrideTags?: string[]) => {
    const tags = overrideTags ?? parseTagInput(batchTagInput);
    if (batchSelectedIds.length === 0 || tags.length === 0) return;
    const res = await api.batchUpdateCharacterTags({
      characterIds: batchSelectedIds,
      addTags: action === 'add' ? tags : [],
      removeTags: action === 'remove' ? tags : [],
    });
    if (!overrideTags) setBatchTagInput('');
    onRefresh();
    if (selected && batchSelectedIds.includes(selected.id)) {
      const nextTags =
        action === 'add'
          ? sortTagsWithFavoriteFirst([...(selected.tags || []), ...tags])
          : (selected.tags || []).filter((t) => !tags.includes(t));
      setSelected({ ...selected, tags: nextTags });
    }
    setStatusMsg(
      action === 'add'
        ? `已为 ${res.updatedCount} 张角色卡批量添加标签：${tags.map((t) => `#${t}`).join(' ')}`
        : `已从 ${res.updatedCount} 张角色卡批量移除标签：${tags.map((t) => `#${t}`).join(' ')}`
    );
  };

  const selectedCharChats = selected ? chatsByCharacter.get(selected.id) || [] : [];
  const selectedSortedTags = selected ? sortTagsWithFavoriteFirst(selected.tags || []) : [];
  const selectedMeta = selected?.cardMeta || {};
  const hasAnyFilter = includedTags.length > 0 || excludedTags.length > 0 || onlyUntagged;

  const showListPane = !isMobileLayout || mobilePage === 'list';
  const showDetailPane = !isMobileLayout || mobilePage === 'detail';

  return (
    <div className="h-full flex flex-col lg:flex-row bg-zinc-950 overflow-hidden">
      {/* Left list (100% full-screen on mobile list page) */}
      {showListPane && (
      <div
        className={
          isMobileLayout
            ? 'flex-1 w-full min-h-0 p-3 flex flex-col gap-2.5 overflow-hidden'
            : 'w-full lg:w-[390px] max-h-[42dvh] lg:max-h-none shrink-0 border-b lg:border-b-0 lg:border-r border-zinc-800 p-3.5 flex flex-col gap-2.5 overflow-hidden'
        }
      >
        {/* Header Row */}
        <div className="flex items-center justify-between gap-1.5 shrink-0">
          <h2 className="text-sm font-semibold text-zinc-100 truncate">
            角色卡库 ({filteredCharacters.length}/{characters.length})
          </h2>
          <div className="flex items-center gap-1 shrink-0">
            {/* List / Grid View Switch */}
            <div className="inline-flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5">
              <button
                onClick={() => toggleViewMode('list')}
                className={`p-1 rounded-md transition-colors ${
                  viewMode === 'list' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="详细列表视图"
              >
                <LayoutList className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => toggleViewMode('grid')}
                className={`p-1 rounded-md transition-colors ${
                  viewMode === 'grid' ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
                title="精简卡面网格视图"
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              onClick={() => setShowCleanupModal(true)}
              className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 text-amber-300"
              title="本地零 Token 冗余标签整理（清理水词/合并同义标签）"
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setBatchMode((v) => !v);
                setBatchSelectedIds([]);
              }}
              className={`text-[11px] flex items-center gap-1 px-2 py-1.5 rounded-lg border transition-colors ${
                batchMode
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-zinc-900 border-zinc-800 hover:bg-zinc-800 text-zinc-300'
              }`}
              title="批量打标签"
            >
              <CheckSquare className="w-3.5 h-3.5" /> {batchMode ? '退出' : '批量'}
            </button>
            <button
              onClick={handleCreate}
              className="text-[11px] flex items-center gap-1 px-2 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            >
              <Plus className="w-3.5 h-3.5" /> 新建
            </button>
          </div>
        </div>

        {/* Batch Tagging Toolbar */}
        {batchMode && (
          <div className="bg-indigo-950/40 border border-indigo-500/40 rounded-xl p-2.5 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-xs">
              <span className="text-indigo-200 font-medium">已勾选 {batchSelectedIds.length} 张角色卡</span>
              <button onClick={selectAllFiltered} className="text-indigo-300 hover:text-white underline">
                全选/取消当前列表
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                value={batchTagInput}
                onChange={(e) => setBatchTagInput(e.target.value)}
                placeholder="输入标签（空格或逗号隔开）"
                className="flex-1 bg-zinc-950 border border-indigo-500/30 rounded-lg px-2.5 py-1 text-xs text-zinc-100 focus:outline-none focus:border-indigo-400"
              />
              <button
                onClick={() => setTagPickerMode('batch')}
                className="px-2 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-[11px] text-zinc-200 shrink-0"
              >
                选标签
              </button>
            </div>
            <div className="flex gap-1.5">
              <button
                onClick={() => handleBatchTags('add')}
                disabled={batchSelectedIds.length === 0 || !batchTagInput.trim()}
                className="flex-1 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs font-medium"
              >
                批量添加
              </button>
              <button
                onClick={() => handleBatchTags('remove')}
                disabled={batchSelectedIds.length === 0 || !batchTagInput.trim()}
                className="px-3 py-1 rounded-lg bg-zinc-800 hover:bg-rose-950/70 hover:text-rose-200 disabled:opacity-40 text-zinc-300 text-xs"
              >
                批量移除
              </button>
            </div>
          </div>
        )}

        {/* Compact Import Dropzone */}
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
            dragging ? 'border-indigo-400 bg-indigo-950/40' : 'border-zinc-700 hover:border-indigo-500 bg-zinc-900/50'
          }`}
        >
          <Upload className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-xs text-zinc-200 font-medium truncate">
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
        <div className="flex gap-1.5 shrink-0">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索角色名、设定、标签或备注..."
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl pl-8 pr-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="bg-zinc-900 border border-zinc-800 rounded-xl px-2 text-[11px] text-zinc-300"
            title="排序方式（收藏始终置顶）"
          >
            <option value="recent_chat">最近玩过</option>
            <option value="updated">最新更新</option>
            <option value="name">名称排序</option>
          </select>
        </div>

        {/* Compact Single-Row Scrollable Tag Filter + Modal Trigger */}
        <div className="shrink-0 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <div className="flex-1 flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
              {allTags.slice(0, 14).map(([tag, count]) => {
                const isFav = tag === FAVORITE_TAG;
                const isInc = includedTags.includes(tag);
                const isExc = excludedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    onClick={() => toggleQuickFilterTag(tag)}
                    className={`shrink-0 inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                      isInc
                        ? isFav
                          ? 'bg-amber-500/30 border-amber-400 text-amber-100 font-medium'
                          : 'bg-indigo-600 border-indigo-500 text-white'
                        : isExc
                        ? 'bg-rose-950/70 border-rose-500/60 text-rose-200 line-through'
                        : isFav
                        ? 'bg-amber-950/35 border-amber-500/40 text-amber-200 hover:bg-amber-950/60'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {isFav && <Star className="w-2.5 h-2.5 text-amber-400 fill-amber-400" />}
                    {isExc && <Minus className="w-2.5 h-2.5 text-rose-400" />}
                    <span>{isFav ? FAVORITE_TAG : `#${tag}`}</span>
                    <span className="opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => setTagPickerMode('filter')}
              className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] transition-colors ${
                hasAnyFilter
                  ? 'bg-indigo-600/25 border-indigo-500/60 text-indigo-200'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
              }`}
              title="打开完整标签筛选弹窗（支持搜索、包含/排除筛选）"
            >
              <Filter className="w-3 h-3 text-indigo-400" />
              全部
            </button>
          </div>

          {hasAnyFilter && (
            <div className="flex flex-wrap items-center gap-1 text-[10px]">
              {onlyUntagged && (
                <span className="px-1.5 py-0.5 rounded bg-amber-600/25 border border-amber-500/40 text-amber-200">
                  仅无标签
                </span>
              )}
              {includedTags.map((t) => (
                <span
                  key={`inc-${t}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-600/30 border border-indigo-500/40 text-indigo-200"
                >
                  +{t}
                  <button onClick={() => setIncludedTags((p) => p.filter((x) => x !== t))}>
                    <X className="w-2.5 h-2.5" />
                  </button>
                </span>
              ))}
              {excludedTags.map((t) => (
                <span
                  key={`exc-${t}`}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-950/70 border border-rose-500/50 text-rose-200"
                >
                  -{t}
                  <button onClick={() => setExcludedTags((p) => p.filter((x) => x !== t))}>
                    <X className="w-2.5 h-2.5" />
                  </button>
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

        {statusMsg && (
          <div className="shrink-0 text-xs px-2.5 py-1.5 rounded-lg bg-indigo-950/60 border border-indigo-500/30 text-indigo-200 flex items-center justify-between gap-2">
            <span className="truncate">{statusMsg}</span>
            <button onClick={() => setStatusMsg(null)} className="text-indigo-300 hover:text-white shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Character Cards Container: Detailed List vs Compact Cover Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5">
          {filteredCharacters.length === 0 ? (
            <div className="text-center py-10 text-xs text-zinc-500">没有符合条件的角色卡</div>
          ) : viewMode === 'list' ? (
            <div className="space-y-1.5">
              {filteredCharacters.map((c) => {
                const isChecked = batchSelectedIds.includes(c.id);
                const isFav = isFavoriteCard(c);
                const cardChats = chatsByCharacter.get(c.id) || [];
                const sortedCardTags = sortTagsWithFavoriteFirst(c.tags || []);
                return (
                  <div
                    key={c.id}
                    onClick={() => (batchMode ? toggleBatchSelect(c.id) : selectCharacterSafely(c))}
                    className={`group flex items-center gap-2.5 p-2 rounded-xl cursor-pointer border transition-colors ${
                      batchMode && isChecked
                        ? 'bg-indigo-600/20 border-indigo-500/50'
                        : selected?.id === c.id
                        ? 'bg-indigo-600/15 border-indigo-500/45'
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
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-zinc-100 truncate">{c.name}</span>
                        {cardChats.length > 0 && (
                          <span className="text-[10px] px-1.5 py-0 rounded bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 shrink-0">
                            {cardChats.length} 对话
                          </span>
                        )}
                      </div>
                      {sortedCardTags.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {sortedCardTags.slice(0, 4).map((t) => {
                            const favTag = t === FAVORITE_TAG;
                            return (
                              <span
                                key={t}
                                className={`inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0 rounded ${
                                  favTag
                                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                                    : 'bg-zinc-800 text-zinc-300'
                                }`}
                              >
                                {favTag && <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}
                                {favTag ? FAVORITE_TAG : `#${t}`}
                              </span>
                            );
                          })}
                          {sortedCardTags.length > 4 && (
                            <span className="text-[10px] text-zinc-500">+{sortedCardTags.length - 4}</span>
                          )}
                        </div>
                      )}
                    </div>
                    {!batchMode && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFavorite(c);
                          }}
                          className={`p-1.5 rounded-lg transition-colors ${
                            isFav
                              ? 'text-amber-400 hover:bg-amber-950/50'
                              : 'text-zinc-600 opacity-0 group-hover:opacity-100 hover:text-amber-300 hover:bg-zinc-800'
                          }`}
                          title={isFav ? '取消收藏' : '添加收藏（置顶）'}
                        >
                          <Star className={`w-3.5 h-3.5 ${isFav ? 'fill-amber-400' : ''}`} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnterChat(c.id);
                          }}
                          className="p-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white"
                          title={cardChats.length > 0 ? '继续最近一次对话' : '开启新对话'}
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Compact Cover Grid View (2~3 columns, cover + name only) */
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-3 gap-2">
              {filteredCharacters.map((c) => {
                const isChecked = batchSelectedIds.includes(c.id);
                const isFav = isFavoriteCard(c);
                const cardChats = chatsByCharacter.get(c.id) || [];
                return (
                  <div
                    key={c.id}
                    onClick={() => (batchMode ? toggleBatchSelect(c.id) : selectCharacterSafely(c))}
                    className={`group relative rounded-xl overflow-hidden cursor-pointer border transition-all bg-zinc-900/60 ${
                      batchMode && isChecked
                        ? 'border-indigo-400 ring-1 ring-indigo-400/50'
                        : selected?.id === c.id
                        ? 'border-indigo-500 ring-1 ring-indigo-500/40'
                        : 'border-zinc-800/80 hover:border-zinc-600'
                    }`}
                  >
                    <div className="aspect-[3/4] w-full bg-zinc-900 relative overflow-hidden">
                      {c.avatarPath ? (
                        <img
                          src={c.avatarPath}
                          alt={c.name}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-2xl font-bold text-zinc-500 bg-zinc-800/60">
                          {c.name.slice(0, 1)}
                        </div>
                      )}

                      {/* Top-left Favorite or Batch Checkbox */}
                      {batchMode ? (
                        <div className="absolute top-1.5 left-1.5 p-1 rounded-md bg-zinc-950/75 text-indigo-400">
                          {isChecked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5 text-zinc-400" />}
                        </div>
                      ) : (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleFavorite(c);
                          }}
                          className={`absolute top-1.5 left-1.5 p-1 rounded-md bg-zinc-950/70 backdrop-blur-sm transition-opacity ${
                            isFav ? 'opacity-100 text-amber-400' : 'opacity-0 group-hover:opacity-100 text-zinc-300 hover:text-amber-300'
                          }`}
                          title={isFav ? '取消收藏' : '收藏并置顶'}
                        >
                          <Star className={`w-3 h-3 ${isFav ? 'fill-amber-400' : ''}`} />
                        </button>
                      )}

                      {/* Hover Quick Enter Chat */}
                      {!batchMode && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEnterChat(c.id);
                          }}
                          className="absolute top-1.5 right-1.5 p-1.5 rounded-lg bg-indigo-600/90 hover:bg-indigo-500 text-white opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                          title={cardChats.length > 0 ? '继续最近对话' : '开启新对话'}
                        >
                          <MessageSquare className="w-3 h-3" />
                        </button>
                      )}

                      {/* Bottom Name Overlay */}
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-2 pt-5 pb-1.5">
                        <div className="text-[11px] font-medium text-zinc-100 truncate">{c.name}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Right editor (100% full-screen with back button on mobile detail page) */}
      {showDetailPane && (
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {isMobileLayout && (
          <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90">
            <button
              onClick={() => {
                if (isDirty && !window.confirm('当前角色卡存在未保存的修改，确定放弃并返回吗？')) return;
                setMobilePage('list');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100"
            >
              ← 返回角色卡库
            </button>
            <span className="text-xs font-semibold text-zinc-200 truncate">{selected?.name || '角色详情'}</span>
            {selected && (
              <button
                onClick={handleSave}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs font-medium shrink-0"
              >
                <Save className="w-3 h-3" /> {isDirty ? '保存*' : '保存'}
              </button>
            )}
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {!selected ? (
          <div className="h-full flex items-center justify-center text-sm text-zinc-500">
            在左侧选择或导入一张 SillyTavern 角色卡
          </div>
        ) : (
          <div className="max-w-3xl space-y-4">
            {/* Character Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <label className="relative group cursor-pointer shrink-0" title="点击更换头像">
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
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={selected.name}
                      onChange={(e) => setSelected({ ...selected, name: e.target.value })}
                      className="text-lg font-bold bg-transparent border-b border-transparent focus:border-indigo-500 focus:outline-none text-zinc-100 min-w-0"
                    />
                    <button
                      onClick={() => handleToggleFavorite(selected)}
                      className={`p-1 rounded-lg transition-colors shrink-0 ${
                        isFavoriteCard(selected)
                          ? 'text-amber-400 bg-amber-950/40'
                          : 'text-zinc-500 hover:text-amber-300 hover:bg-zinc-800'
                      }`}
                      title={isFavoriteCard(selected) ? '取消收藏' : '收藏此角色卡（始终置顶）'}
                    >
                      <Star className={`w-4 h-4 ${isFavoriteCard(selected) ? 'fill-amber-400' : ''}`} />
                    </button>
                  </div>
                  <div className="text-xs text-zinc-400 mt-0.5">
                    已绑定 {(selected.linkedLorebookIds || []).length} 本世界书 · {selectedCharChats.length} 条对话记录
                    {selected.alternateGreetings.length > 0 && ` · ${selected.alternateGreetings.length + 1} 个开场白`}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedCharChats.length > 0 && (
                  <button
                    onClick={() => onOpenChat(selectedCharChats[0].id)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium"
                    title="继续该角色最近一次对话"
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> 继续对话
                  </button>
                )}
                <button
                  onClick={() => onStartChat(selected.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium ${
                    selectedCharChats.length > 0
                      ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" /> 新建对话
                </button>
                <button
                  onClick={handleSave}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> {isDirty ? '保存*' : '保存'}
                </button>
                <button
                  onClick={() => handleOpenUpdateModal(selected)}
                  className="flex items-center gap-1.5 px-2.5 py-2 rounded-xl bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/40 text-violet-200 text-xs font-medium"
                  title="上传新版角色卡（保留全部历史对话与个人资料备注）"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> 更新卡
                </button>
                <button
                  onClick={() => handleDuplicate(selected.id)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="复制角色卡"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <a
                  href={`/api/characters/${selected.id}/export-png`}
                  className="flex items-center gap-1 px-2.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-emerald-300 text-xs"
                  title="导出标准 SillyTavern V2 PNG 角色卡"
                >
                  <Download className="w-3.5 h-3.5" /> PNG
                </a>
                <button
                  onClick={() => handleExportJson(selected)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300"
                  title="导出 ST V2 JSON"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={() => handleDelete(selected.id)}
                  className="p-2 rounded-xl bg-zinc-900 hover:bg-rose-950/60 border border-zinc-800 text-zinc-400 hover:text-rose-400"
                  title="删除角色卡"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Collapsible Character Chat History */}
            {selectedCharChats.length > 0 && (
              <div className="bg-zinc-900/50 border border-zinc-800 rounded-xl overflow-hidden">
                <button
                  onClick={() => setShowCharChats((v) => !v)}
                  className="w-full px-3.5 py-2 flex items-center justify-between text-xs text-zinc-300 hover:bg-zinc-900/80"
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    <History className="w-3.5 h-3.5 text-emerald-400" />
                    该角色的历史对话 / 分支 ({selectedCharChats.length})
                  </span>
                  {showCharChats ? <ChevronDown className="w-3.5 h-3.5 text-zinc-400" /> : <ChevronRight className="w-3.5 h-3.5 text-zinc-400" />}
                </button>
                {showCharChats && (
                  <div className="border-t border-zinc-800/80 divide-y divide-zinc-800/50 max-h-44 overflow-y-auto">
                    {selectedCharChats.map((ch) => (
                      <button
                        key={ch.id}
                        onClick={() => onOpenChat(ch.id)}
                        className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left text-xs hover:bg-zinc-800/60 transition-colors"
                      >
                        <span className="flex items-center gap-1.5 text-zinc-200 truncate">
                          {ch.parentChatId && <GitBranch className="w-3 h-3 text-amber-400 shrink-0" />}
                          <span className="truncate">{ch.title}</span>
                        </span>
                        <span className="text-[10px] text-zinc-500 shrink-0">
                          {new Date(ch.updatedAt).toLocaleString('zh-CN', { hour12: false })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Enhanced Character Tags Editor */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-zinc-300">
                  <Tag className="w-3.5 h-3.5 text-indigo-400" /> 角色标签 ({selectedSortedTags.length})
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setTagPickerMode('single')}
                    className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200"
                  >
                    从标签库选取
                  </button>
                  <button
                    onClick={() => setShowCleanupModal(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-amber-300"
                    title="本地零 Token 规则扫描冗余/水词/近义重复标签"
                  >
                    <Sparkles className="w-3 h-3" /> 冗余整理
                  </button>
                  <button
                    onClick={handleRunAiSuggestTags}
                    disabled={aiSuggestLoading}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/40 text-[11px] text-indigo-200 disabled:opacity-50"
                    title="按需调用副手模型分析角色设定并推荐标签（会消耗少量 Token）"
                  >
                    {aiSuggestLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                    {aiSuggestLoading ? '分析中...' : 'AI 自动分析'}
                  </button>
                </div>
              </div>

              {/* Current Tags on Card (`收藏` always first) */}
              <div className="flex flex-wrap items-center gap-1.5">
                {selectedSortedTags.length === 0 ? (
                  <span className="text-[11px] text-zinc-500">暂无标签，可在下方输入、从标签库选取或点「AI 自动分析」</span>
                ) : (
                  selectedSortedTags.map((t) => {
                    const isFav = t === FAVORITE_TAG;
                    return (
                      <span
                        key={t}
                        className={`inline-flex items-center gap-1 text-xs px-2.5 py-0.5 rounded-md border ${
                          isFav
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-200 font-medium'
                            : 'bg-indigo-500/20 border-indigo-500/40 text-indigo-200'
                        }`}
                      >
                        {isFav && <Star className="w-3 h-3 fill-amber-400 text-amber-400" />}
                        {isFav ? FAVORITE_TAG : `#${t}`}
                        <button onClick={() => toggleTagOnSelected(t)} className="hover:text-white">
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>

              {/* Add Tag Input */}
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
                  placeholder="输入标签（空格/逗号隔开，自动检测近似或跨语言已有标签）"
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

              {/* Similar / Cross-language Tag Conflict Prompt */}
              {pendingConflicts.length > 0 && (
                <div className="p-2.5 rounded-xl bg-amber-950/35 border border-amber-600/50 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-amber-200 font-medium">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                      检测到已有相近 / 同义标签，请选择直接使用旧标签或仍新建：
                    </span>
                    <button
                      onClick={() => setPendingConflicts([])}
                      className="text-amber-300/70 hover:text-amber-100 text-[11px]"
                    >
                      全部忽略
                    </button>
                  </div>
                  {pendingConflicts.map((c) => (
                    <div
                      key={c.inputTag}
                      className="flex flex-wrap items-center justify-between gap-2 bg-zinc-950/70 border border-amber-500/25 rounded-lg px-2.5 py-1.5"
                    >
                      <div className="text-[11px] text-zinc-300">
                        待添加 <span className="text-amber-200 font-semibold">#{c.inputTag}</span>，近似已有：
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {c.matches.map((m) => (
                          <button
                            key={m.existingTag}
                            onClick={() => resolveConflict(c, m.existingTag)}
                            className="px-2 py-0.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-[11px]"
                            title={m.label}
                          >
                            用已有 #{m.existingTag}
                          </button>
                        ))}
                        <button
                          onClick={() => resolveConflict(c, c.inputTag)}
                          className="px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px]"
                        >
                          仍新建 #{c.inputTag}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* On-Demand AI Suggested Tags Review Box */}
              {aiSuggestions && (
                <div className="p-3 rounded-xl bg-indigo-950/35 border border-indigo-500/40 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-indigo-200 flex items-center gap-1.5">
                      <Wand2 className="w-3.5 h-3.5 text-indigo-400" /> AI 推荐标签（勾选后应用）
                    </span>
                    <button onClick={() => setAiSuggestions(null)} className="text-zinc-400 hover:text-white">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {aiSuggestions.map((s, idx) => (
                      <label
                        key={s.tag}
                        className="flex items-center gap-2 px-2 py-1 rounded-lg bg-zinc-950/60 hover:bg-zinc-900 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={s.checked}
                          disabled={s.alreadyOnCard}
                          onChange={(e) =>
                            setAiSuggestions((prev) =>
                              prev ? prev.map((x, i) => (i === idx ? { ...x, checked: e.target.checked } : x)) : null
                            )
                          }
                          className="accent-indigo-500"
                        />
                        <span className="font-medium text-zinc-100">#{s.tag}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded ${
                            s.alreadyOnCard
                              ? 'bg-zinc-800 text-zinc-400'
                              : s.isExisting
                              ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-500/30'
                              : 'bg-sky-950/60 text-sky-300 border border-sky-500/30'
                          }`}
                        >
                          {s.alreadyOnCard ? '已有' : s.isExisting ? '复用库内' : '新建'}
                        </span>
                        {s.reason && <span className="text-[11px] text-zinc-400 truncate">{s.reason}</span>}
                      </label>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      onClick={() => setAiSuggestions(null)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px]"
                    >
                      取消
                    </button>
                    <button
                      onClick={handleApplyAiSuggestions}
                      className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                    >
                      应用勾选标签
                    </button>
                  </div>
                </div>
              )}

              {/* Compact Single-Row Scrollable Quick-Pick Pool (`收藏` first) */}
              {allTags.length > 0 && (
                <div className="pt-1.5 border-t border-zinc-800/70 flex items-center gap-1.5">
                  <span className="text-[11px] text-zinc-500 shrink-0">快捷：</span>
                  <div className="flex-1 flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
                    {allTags.slice(0, 14).map(([t]) => {
                      const isFav = t === FAVORITE_TAG;
                      const has = selectedSortedTags.includes(t);
                      return (
                        <button
                          key={t}
                          onClick={() => toggleTagOnSelected(t)}
                          className={`shrink-0 inline-flex items-center gap-0.5 text-[11px] px-2 py-0.5 rounded-md border transition-colors ${
                            has
                              ? isFav
                                ? 'bg-amber-500/25 border-amber-400/60 text-amber-200'
                                : 'bg-indigo-600/30 border-indigo-500/50 text-indigo-200'
                              : isFav
                              ? 'bg-amber-950/30 border-amber-500/35 text-amber-200/80 hover:text-amber-100'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {isFav && <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />}
                          {has ? '✓ ' : '+ '}
                          {isFav ? FAVORITE_TAG : `#${t}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Character Card Info & Custom Metadata Fields */}
            <div className="bg-zinc-900/60 border border-zinc-800 rounded-xl overflow-hidden">
              <button
                onClick={() => setShowCardMeta((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-zinc-200 hover:bg-zinc-900"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <FileText className="w-3.5 h-3.5 text-sky-400" />
                  角色卡信息 &amp; 自定义备注（来源网址 / 作者 / 自由栏目，更新卡时自动保留）
                </span>
                <div className="flex items-center gap-2 text-[11px] text-zinc-500">
                  {(selectedMeta.sourceUrl || selectedMeta.author || selectedMeta.notes || (selectedMeta.customFields || []).length > 0) && (
                    <span className="text-sky-400">已填写</span>
                  )}
                  {showCardMeta ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </div>
              </button>
              {showCardMeta && (
                <div className="px-3.5 pb-3.5 pt-2 border-t border-zinc-800/80 space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">来源网址 (URL)</label>
                      <div className="flex items-center gap-1.5">
                        <input
                          value={selectedMeta.sourceUrl || ''}
                          onChange={(e) => updateCardMeta({ sourceUrl: e.target.value })}
                          placeholder="https://chub.ai/... 或社区原帖地址"
                          className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                        />
                        {selectedMeta.sourceUrl && /^https?:\/\//i.test(selectedMeta.sourceUrl.trim()) && (
                          <a
                            href={selectedMeta.sourceUrl.trim()}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 rounded-lg bg-zinc-800 hover:bg-indigo-600 text-zinc-300 hover:text-white shrink-0"
                            title="在新标签页打开来源链接"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="text-[11px] text-zinc-400 block mb-1">作者 / 汉化来源</label>
                      <input
                        value={selectedMeta.author || ''}
                        onChange={(e) => updateCardMeta({ author: e.target.value })}
                        placeholder="作者名、汉化组或版本说明"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] text-zinc-400 block mb-1">个人备注 / 游玩说明</label>
                    <textarea
                      rows={2}
                      value={selectedMeta.notes || ''}
                      onChange={(e) => updateCardMeta({ notes: e.target.value })}
                      placeholder="记录推荐预设、玩法注意事项、剧情分支想法等..."
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-xs text-zinc-200 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-zinc-400">自定义栏目</span>
                      <button
                        onClick={() =>
                          updateCardMeta({
                            customFields: [...(selectedMeta.customFields || []), { key: '', value: '' }],
                          })
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200"
                      >
                        <Plus className="w-3 h-3" /> 添加栏目
                      </button>
                    </div>
                    {(selectedMeta.customFields || []).map((field, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          value={field.key}
                          onChange={(e) => {
                            const next = [...(selectedMeta.customFields || [])];
                            next[idx] = { ...next[idx], key: e.target.value };
                            updateCardMeta({ customFields: next });
                          }}
                          placeholder="栏目名（如：推荐预设）"
                          className="w-36 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                        />
                        <input
                          value={field.value}
                          onChange={(e) => {
                            const next = [...(selectedMeta.customFields || [])];
                            next[idx] = { ...next[idx], value: e.target.value };
                            updateCardMeta({ customFields: next });
                          }}
                          placeholder="栏目内容..."
                          className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1 text-xs text-zinc-200"
                        />
                        <button
                          onClick={() => {
                            const next = (selectedMeta.customFields || []).filter((_, i) => i !== idx);
                            updateCardMeta({ customFields: next });
                          }}
                          className="p-1 rounded text-zinc-500 hover:text-rose-400"
                          title="删除栏目"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Character Lorebook Binder */}
            <LorebookBinder
              title="绑定到此角色卡的世界书"
              lorebooks={lorebooks}
              characters={characters}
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
      </div>
      )}

      {/* Tag Picker Modal (Filter / Single Card / Batch) */}
      {tagPickerMode === 'filter' && (
        <TagPickerModal
          mode="filter"
          title="筛选角色卡标签"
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
          onClose={() => setTagPickerMode(null)}
        />
      )}

      {tagPickerMode === 'single' && selected && (
        <TagPickerModal
          mode="select"
          title={`为「${selected.name}」选择已有标签`}
          allTags={allTags}
          selectedTags={selectedSortedTags}
          confirmLabel="保存所选标签"
          onConfirmSelect={handleApplySelectedTagsFromPicker}
          onClose={() => setTagPickerMode(null)}
        />
      )}

      {tagPickerMode === 'batch' && (
        <TagPickerModal
          mode="select"
          title="选择要批量操作的标签"
          allTags={allTags}
          selectedTags={parseTagInput(batchTagInput)}
          confirmLabel="填入批量输入框"
          onConfirmSelect={(tags) => setBatchTagInput(tags.join(' '))}
          onClose={() => setTagPickerMode(null)}
        />
      )}

      {/* Zero-LLM Redundant Tag Cleanup Modal */}
      {showCleanupModal && (
        <TagCleanupModal
          characters={characters}
          currentCharacterId={selected?.id || null}
          onApplyCleanup={handleApplyCleanup}
          onClose={() => setShowCleanupModal(false)}
        />
      )}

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
