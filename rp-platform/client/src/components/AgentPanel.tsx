import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Send,
  ShieldCheck,
  Zap,
  CheckCircle2,
  XCircle,
  Play,
  Trash2,
  Loader2,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Plus,
  Pin,
  Sliders,
  Scissors,
  Eraser,
  X,
  Save,
  MessageSquare,
  Pencil,
} from 'lucide-react';
import type {
  AgentAction,
  AgentActionResult,
  AgentProfile,
  AgentSession,
  AgentSessionMessage,
  AgentToolGroup,
  CharacterCard,
  Lorebook,
  Preset,
} from '../types';
import { api } from '../api';

interface AgentPanelProps {
  characters: CharacterCard[];
  lorebooks: Lorebook[];
  presets: Preset[];
  onPlatformMutated: () => Promise<void>;
}

const TOOL_GROUP_META: Array<{ id: AgentToolGroup; label: string }> = [
  { id: 'characters', label: '角色卡' },
  { id: 'lorebooks', label: '世界书' },
  { id: 'presets', label: '预设编排' },
  { id: 'regex', label: '正则规则' },
  { id: 'settings', label: '平台设置' },
  { id: 'scripts', label: '脚本开关' },
  { id: 'plugins', label: '扩展插件' },
];

const QUICK_PROMPTS_BY_PROFILE: Record<string, string[]> = {
  'builtin-general': [
    '把动静结合杀八股的重复阈值调到 4，并开启脚本全局静音（写卡模式）',
    '列出我当前的角色卡和脚本，并给出优化建议',
    '帮我新建一条全局正则，隐藏正文里的 <ooc>...</ooc> 注释标签',
  ],
  'builtin-card-writer': [
    '帮我写一张赛博朋克义体女侦探「林晚」的完整角色卡，要求性格有反差、开场白电影感强',
    '参考我挂载的角色卡风格，帮我创作一位同世界观的反派宿敌角色卡',
    '帮我润色当前挂载角色卡的开场白与防 OOC 行为锚点',
  ],
  'builtin-lorebook-architect': [
    '帮我新建一本《雾都蒸汽朋克》世界书，按势力、核心城区、禁忌科技拆分成 4 条精炼条目',
    '基于我挂载的角色卡，为其配套生成 3 条关键背景与关联人物的世界书条目',
  ],
  'builtin-regex-plugin-smith': [
    '帮我写一条显示正则，把 <thought>...</thought> 包裹的内容隐藏掉',
    '帮我定制一个「番茄钟专注计时器」桌面浮窗扩展插件并启用',
  ],
};

export const AgentPanel: React.FC<AgentPanelProps> = ({
  characters,
  lorebooks,
  presets,
  onPlatformMutated,
}) => {
  const [profiles, setProfiles] = useState<AgentProfile[]>([]);
  const [sessions, setSessions] = useState<AgentSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  const [requireConfirm, setRequireConfirm] = useState(true);
  const [expandedArgs, setExpandedArgs] = useState<Record<string, boolean>>({});
  const [showPinModal, setShowPinModal] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [editingProfile, setEditingProfile] = useState<AgentProfile | null>(null);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameSessionDraft, setRenameSessionDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadData = async () => {
    const [profs, sess] = await Promise.all([api.listAgentProfiles(), api.listAgentSessions()]);
    setProfiles(profs);
    if (sess.length === 0) {
      const created = await api.createAgentSession({ title: '默认管家会话', profileId: 'builtin-general' });
      setSessions([created]);
      setActiveSessionId(created.id);
    } else {
      setSessions(sess);
      setActiveSessionId((prev) => (prev && sess.some((s) => s.id === prev) ? prev : sess[0].id));
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) || sessions[0] || null,
    [sessions, activeSessionId]
  );

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeSession?.profileId) || profiles[0] || null,
    [profiles, activeSession?.profileId]
  );

  const scrollToBottom = () => {
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const patchLocalSession = (updated: AgentSession) => {
    setSessions((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
  };

  const handleNewSession = async (profileId?: string) => {
    const pid = profileId || activeSession?.profileId || 'builtin-general';
    const prof = profiles.find((p) => p.id === pid);
    const created = await api.createAgentSession({
      title: prof ? `${prof.icon} 新会话` : '新管家会话',
      profileId: pid,
      modelTarget: activeSession?.modelTarget || 'assistant',
    });
    setSessions((prev) => [created, ...prev]);
    setActiveSessionId(created.id);
  };

  const handleDeleteSession = async (id: string) => {
    if (!window.confirm('确定删除这个管家会话吗？')) return;
    await api.deleteAgentSession(id);
    const next = sessions.filter((s) => s.id !== id);
    if (next.length === 0) {
      const created = await api.createAgentSession({ title: '新管家会话', profileId: 'builtin-general' });
      setSessions([created]);
      setActiveSessionId(created.id);
    } else {
      setSessions(next);
      if (activeSessionId === id) setActiveSessionId(next[0].id);
    }
  };

  const handleClearContext = async () => {
    if (!activeSession) return;
    if (!window.confirm('确定清空当前会话的上下文记录吗？（保留挂载的参考资产与模式设置）')) return;
    const cleared = await api.clearAgentSession(activeSession.id);
    patchLocalSession(cleared);
  };

  const handleTruncateFrom = async (msgIndex: number) => {
    if (!activeSession) return;
    const kept = activeSession.messages.slice(0, msgIndex + 1);
    const updated = await api.updateAgentSession(activeSession.id, { messages: kept });
    patchLocalSession(updated);
  };

  const handleUpdateSessionConfig = async (patch: Partial<AgentSession>) => {
    if (!activeSession) return;
    const updated = await api.updateAgentSession(activeSession.id, patch);
    patchLocalSession(updated);
  };

  const togglePinnedChar = (charId: string) => {
    if (!activeSession) return;
    const has = activeSession.pinnedCharacterIds.includes(charId);
    const next = has
      ? activeSession.pinnedCharacterIds.filter((x) => x !== charId)
      : [...activeSession.pinnedCharacterIds, charId];
    handleUpdateSessionConfig({ pinnedCharacterIds: next });
  };

  const togglePinnedLb = (lbId: string) => {
    if (!activeSession) return;
    const has = activeSession.pinnedLorebookIds.includes(lbId);
    const next = has
      ? activeSession.pinnedLorebookIds.filter((x) => x !== lbId)
      : [...activeSession.pinnedLorebookIds, lbId];
    handleUpdateSessionConfig({ pinnedLorebookIds: next });
  };

  const togglePinnedPreset = (presetId: string) => {
    if (!activeSession) return;
    const cur = activeSession.pinnedPresetIds || [];
    const has = cur.includes(presetId);
    const next = has ? cur.filter((x) => x !== presetId) : [...cur, presetId];
    handleUpdateSessionConfig({ pinnedPresetIds: next });
  };

  const handleSend = async (overrideText?: string) => {
    const text = (overrideText ?? input).trim();
    if (!text || loading || !activeSession) return;

    const optimisticUser: AgentSessionMessage = {
      id: `tmp_u_${Date.now()}`,
      role: 'user',
      content: text,
    };
    patchLocalSession({ ...activeSession, messages: [...activeSession.messages, optimisticUser] });
    if (!overrideText) setInput('');
    setLoading(true);
    scrollToBottom();

    try {
      const res = await api.agentPlan({
        sessionId: activeSession.id,
        message: text,
        modelTarget: activeSession.modelTarget,
        profileId: activeSession.profileId,
        pinnedCharacterIds: activeSession.pinnedCharacterIds,
        pinnedLorebookIds: activeSession.pinnedLorebookIds,
        pinnedPresetIds: activeSession.pinnedPresetIds || [],
        autoExecute: !requireConfirm,
      });

      const refreshed = await api.listAgentSessions();
      setSessions(refreshed);

      if (res.executed && res.results.some((r) => r.ok)) {
        await onPlatformMutated();
      }
    } catch (err: any) {
      const errMsg: AgentSessionMessage = {
        id: `e_${Date.now()}`,
        role: 'assistant',
        content: `❌ 请求失败：${err?.message || '未知错误'}（请检查模型路由配置）`,
      };
      setSessions((prev) =>
        prev.map((s) =>
          s.id === activeSession.id ? { ...s, messages: [...s.messages, errMsg] } : s
        )
      );
    } finally {
      setLoading(false);
      scrollToBottom();
    }
  };

  const handleExecuteActions = async (msgId: string, actionsToRun: AgentAction[]) => {
    if (!activeSession || actionsToRun.length === 0) return;
    setExecutingId(msgId);
    try {
      const res = await api.agentExecute(actionsToRun, {
        sessionId: activeSession.id,
        messageId: msgId,
      });
      setSessions((prev) =>
        prev.map((s) => {
          if (s.id !== activeSession.id) return s;
          return {
            ...s,
            messages: s.messages.map((m) => {
              if (m.id !== msgId) return m;
              const nextResults: Record<string, AgentActionResult> = { ...(m.results || {}) };
              for (const r of res.results) nextResults[r.actionId] = r;
              return { ...m, results: nextResults };
            }),
          };
        })
      );
      if (res.results.some((r) => r.ok)) {
        await onPlatformMutated();
      }
    } catch (err: any) {
      alert(`执行失败：${err?.message || '未知错误'}`);
    } finally {
      setExecutingId(null);
    }
  };

  const handleDismissAction = async (msgId: string, actionId: string) => {
    if (!activeSession) return;
    const nextMsgs = activeSession.messages.map((m) =>
      m.id === msgId ? { ...m, dismissedIds: [...(m.dismissedIds || []), actionId] } : m
    );
    const updated = await api.updateAgentSession(activeSession.id, { messages: nextMsgs });
    patchLocalSession(updated);
  };

  const handleSaveProfile = async () => {
    if (!editingProfile) return;
    if (editingProfile.id === '__new__') {
      const created = await api.createAgentProfile({
        name: editingProfile.name,
        icon: editingProfile.icon,
        description: editingProfile.description,
        systemPrompt: editingProfile.systemPrompt,
        enabledToolGroups: editingProfile.enabledToolGroups,
      });
      const list = await api.listAgentProfiles();
      setProfiles(list);
      setEditingProfile(created);
      if (activeSession) {
        await handleUpdateSessionConfig({ profileId: created.id });
      }
    } else {
      const saved = await api.updateAgentProfile(editingProfile.id, {
        name: editingProfile.name,
        icon: editingProfile.icon,
        description: editingProfile.description,
        systemPrompt: editingProfile.systemPrompt,
        enabledToolGroups: editingProfile.enabledToolGroups,
      });
      const list = await api.listAgentProfiles();
      setProfiles(list);
      setEditingProfile(saved);
    }
  };

  const handleDeleteProfile = async (id: string) => {
    if (!window.confirm('确定删除此自定义 Agent 预设吗？')) return;
    await api.deleteAgentProfile(id);
    const list = await api.listAgentProfiles();
    setProfiles(list);
    setEditingProfile(list[0] || null);
  };

  const pinnedCount =
    (activeSession?.pinnedCharacterIds.length || 0) +
    (activeSession?.pinnedLorebookIds.length || 0) +
    (activeSession?.pinnedPresetIds?.length || 0);
  const quickPrompts =
    QUICK_PROMPTS_BY_PROFILE[activeProfile?.id || 'builtin-general'] ||
    QUICK_PROMPTS_BY_PROFILE['builtin-general'];

  return (
    <div className="flex-1 flex h-full overflow-hidden bg-zinc-950">
      {/* Left Multi-Session Sidebar */}
      <aside className="w-60 shrink-0 border-r border-zinc-800/80 bg-zinc-900/40 flex flex-col">
        <div className="p-3 border-b border-zinc-800/80 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <Bot className="w-4 h-4 text-sky-400" />
            管家会话 ({sessions.length})
          </span>
          <button
            onClick={() => handleNewSession()}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-[11px] text-white font-medium"
            title="新建独立上下文会话"
          >
            <Plus className="w-3 h-3" />
            新建
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sessions.map((s) => {
            const prof = profiles.find((p) => p.id === s.profileId);
            const selected = s.id === activeSession?.id;
            const isRenaming = renamingSessionId === s.id;
            const saveSessionRename = async () => {
              const trimmed = renameSessionDraft.trim();
              setRenamingSessionId(null);
              if (!trimmed || trimmed === s.title) return;
              const updated = await api.updateAgentSession(s.id, { title: trimmed });
              patchLocalSession(updated);
            };
            return (
              <div
                key={s.id}
                onClick={() => !isRenaming && setActiveSessionId(s.id)}
                className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl cursor-pointer transition ${
                  selected
                    ? 'bg-sky-600/20 border border-sky-500/40 text-zinc-100'
                    : 'text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200 border border-transparent'
                }`}
              >
                <div className="min-w-0 flex-1">
                  {isRenaming ? (
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <input
                        autoFocus
                        value={renameSessionDraft}
                        onChange={(e) => setRenameSessionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') saveSessionRename();
                          if (e.key === 'Escape') setRenamingSessionId(null);
                        }}
                        onBlur={saveSessionRename}
                        className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-zinc-950 border border-sky-500 text-xs text-zinc-100 focus:outline-none"
                      />
                    </div>
                  ) : (
                    <>
                      <div className="text-xs font-medium truncate flex items-center gap-1">
                        <span>{prof?.icon || '🛠️'}</span>
                        <span className="truncate">{s.title}</span>
                      </div>
                      <div className="text-[10px] text-zinc-500 flex items-center gap-1.5 mt-0.5">
                        <span>{s.messages.length} 条消息</span>
                        {s.pinnedCharacterIds.length + s.pinnedLorebookIds.length + (s.pinnedPresetIds?.length || 0) > 0 && (
                          <span className="text-amber-400/90">
                            · 挂载 {s.pinnedCharacterIds.length + s.pinnedLorebookIds.length + (s.pinnedPresetIds?.length || 0)}
                          </span>
                        )}
                      </div>
                    </>
                  )}
                </div>
                {!isRenaming && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setRenamingSessionId(s.id);
                        setRenameSessionDraft(s.title);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700 text-zinc-500 hover:text-sky-300"
                      title="重命名会话"
                    >
                      <Pencil className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteSession(s.id);
                      }}
                      className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700 text-zinc-500 hover:text-rose-400"
                      title="删除会话"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Agent Conversation Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Toolbar */}
        <div className="px-5 py-3 border-b border-zinc-800/80 bg-zinc-900/50 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 flex-wrap">
              {/* Profile Selector */}
              <select
                value={activeSession?.profileId || 'builtin-general'}
                onChange={(e) => handleUpdateSessionConfig({ profileId: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-sky-500/40 text-xs font-medium text-sky-200"
                title="切换当前会话的专精工作模式/写卡预设"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.icon} {p.name}
                  </option>
                ))}
              </select>

              <button
                onClick={() => {
                  setEditingProfile(activeProfile || profiles[0] || null);
                  setShowProfileModal(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
                title="编辑或新建 Agent 专精预设（自定义写卡提示词与工具权限）"
              >
                <Sliders className="w-3.5 h-3.5 text-sky-400" />
                专精预设
              </button>

              <button
                onClick={() => setShowPinModal(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs border transition ${
                  pinnedCount > 0
                    ? 'bg-amber-950/40 border-amber-600/50 text-amber-200'
                    : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                }`}
                title="手动挂载参考角色卡或世界书，让 AI 精准对齐设定与文风"
              >
                <Pin className="w-3.5 h-3.5" />
                参考资产 {pinnedCount > 0 ? `(${pinnedCount})` : ''}
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={activeSession?.modelTarget || 'assistant'}
                onChange={(e) =>
                  handleUpdateSessionConfig({ modelTarget: e.target.value as 'assistant' | 'main' })
                }
                className="px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-700 text-xs text-zinc-200"
              >
                <option value="assistant">副手模型（快速省费）</option>
                <option value="main">主力模型（复杂写卡推荐）</option>
              </select>

              <button
                onClick={() => setRequireConfirm((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                  requireConfirm
                    ? 'bg-emerald-950/40 border-emerald-600/50 text-emerald-300'
                    : 'bg-amber-950/40 border-amber-600/50 text-amber-300'
                }`}
              >
                {requireConfirm ? (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    执行前确认
                  </>
                ) : (
                  <>
                    <Zap className="w-3.5 h-3.5" />
                    自动执行
                  </>
                )}
              </button>

              <button
                onClick={handleClearContext}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
                title="清空当前会话上下文（防止旧话题干扰）"
              >
                <Eraser className="w-3.5 h-3.5" />
                清理上下文
              </button>
            </div>
          </div>

          {activeProfile && (
            <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-400">
              <span className="truncate">{activeProfile.description}</span>
              <span className="shrink-0 text-zinc-500">
                开放工具：
                {activeProfile.enabledToolGroups
                  .map((g) => TOOL_GROUP_META.find((m) => m.id === g)?.label || g)
                  .join(' / ') || '仅对话建议'}
              </span>
            </div>
          )}
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div className="max-w-3xl mx-auto space-y-4">
            {(!activeSession || activeSession.messages.length === 0) && (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 text-xs text-zinc-300 space-y-2">
                <div className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <span>{activeProfile?.icon || '🛠️'}</span>
                  <span>{activeProfile?.name || 'Agent 管家'} 已就绪</span>
                </div>
                <p className="text-zinc-400 leading-relaxed">
                  每个会话拥有独立上下文并自动持久化保存。你可以随时切换上方的「专精模式」（如角色卡写卡器、世界书架构师），并通过「参考资产」精准挂载已有卡片或世界书。
                </p>
              </div>
            )}

            {(activeSession?.messages || []).map((m, idx) => {
              const isUser = m.role === 'user';
              const pendingActions = (m.actions || []).filter(
                (a) => !m.results?.[a.id] && !(m.dismissedIds || []).includes(a.id)
              );
              return (
                <div key={m.id} className={`group flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[90%] rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-sky-600 text-white'
                        : 'bg-zinc-900 border border-zinc-800 text-zinc-200'
                    }`}
                  >
                    {m.content}
                  </div>
                  <button
                    onClick={() => handleTruncateFrom(idx)}
                    className="opacity-0 group-hover:opacity-100 mt-1 text-[10px] text-zinc-500 hover:text-amber-300 inline-flex items-center gap-1 transition"
                    title="截断此条之后的所有上下文"
                  >
                    <Scissors className="w-2.5 h-2.5" />
                    保留到此条（截断后续）
                  </button>

                  {m.actions && m.actions.length > 0 && (
                    <div className="mt-2 w-full max-w-[90%] space-y-2">
                      {pendingActions.length > 1 && (
                        <div className="flex justify-end">
                          <button
                            onClick={() => handleExecuteActions(m.id, pendingActions)}
                            disabled={executingId === m.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-medium disabled:opacity-50"
                          >
                            <Play className="w-3 h-3" />
                            一键确认执行全部 ({pendingActions.length})
                          </button>
                        </div>
                      )}

                      {m.actions.map((act) => {
                        const res = m.results?.[act.id];
                        const dismissed = (m.dismissedIds || []).includes(act.id);
                        const isExpanded = Boolean(expandedArgs[act.id]);
                        return (
                          <div
                            key={act.id}
                            className={`rounded-xl border p-3 text-xs space-y-2 ${
                              res
                                ? res.ok
                                  ? 'bg-emerald-950/25 border-emerald-700/50'
                                  : 'bg-rose-950/25 border-rose-700/50'
                                : dismissed
                                ? 'bg-zinc-900/40 border-zinc-800/60 opacity-50'
                                : 'bg-zinc-900/90 border-sky-700/50'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="px-1.5 py-0.5 rounded bg-zinc-800 font-mono text-[10px] text-sky-300">
                                    {act.tool}
                                  </span>
                                  <span className="font-medium text-zinc-100">{act.summary}</span>
                                </div>
                                {res && (
                                  <div
                                    className={`mt-1.5 flex items-center gap-1.5 text-[11px] ${
                                      res.ok ? 'text-emerald-300' : 'text-rose-300'
                                    }`}
                                  >
                                    {res.ok ? (
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                    ) : (
                                      <XCircle className="w-3.5 h-3.5 shrink-0" />
                                    )}
                                    <span>{res.message}</span>
                                  </div>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  onClick={() =>
                                    setExpandedArgs((prev) => ({ ...prev, [act.id]: !prev[act.id] }))
                                  }
                                  className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-300 inline-flex items-center gap-1"
                                >
                                  参数
                                  {isExpanded ? (
                                    <ChevronUp className="w-3 h-3" />
                                  ) : (
                                    <ChevronDown className="w-3 h-3" />
                                  )}
                                </button>
                                {!res && !dismissed && (
                                  <>
                                    <button
                                      onClick={() => handleExecuteActions(m.id, [act])}
                                      disabled={executingId === m.id}
                                      className="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium disabled:opacity-50"
                                    >
                                      确认执行
                                    </button>
                                    <button
                                      onClick={() => handleDismissAction(m.id, act.id)}
                                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 text-[11px]"
                                    >
                                      忽略
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isExpanded && (
                              <pre className="p-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-300 overflow-x-auto max-h-56">
                                {JSON.stringify(act.args, null, 2)}
                              </pre>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-sky-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                正在按「{activeProfile?.name || 'Agent 管家'}」模式生成方案...
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {/* Quick Prompts & Input */}
        <div className="px-6 py-3 border-t border-zinc-800/80 bg-zinc-900/50 space-y-2">
          <div className="max-w-3xl mx-auto flex flex-wrap gap-1.5">
            {quickPrompts.map((q) => (
              <button
                key={q}
                onClick={() => setInput(q)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-300 transition"
              >
                <Sparkles className="w-3 h-3 text-sky-400" />
                <span className="truncate max-w-[260px]">{q}</span>
              </button>
            ))}
          </div>

          <div className="max-w-3xl mx-auto flex items-end gap-2.5">
            <textarea
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder={`向「${activeProfile?.name || 'Agent 管家'}」下达指令...`}
              className="flex-1 px-3.5 py-2.5 rounded-xl bg-zinc-900 border border-zinc-700/80 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-500 resize-none"
            />
            <button
              onClick={() => handleSend()}
              disabled={loading || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              发送
            </button>
          </div>
        </div>
      </div>

      {/* Pinned Reference Assets Modal */}
      {showPinModal && activeSession && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-zinc-950 border border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <div className="px-4 py-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                <Pin className="w-3.5 h-3.5 text-amber-400" />
                挂载当前会话的参考资产（完整注入给 Agent）
              </span>
              <button onClick={() => setShowPinModal(false)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-4 text-xs">
              <div>
                <div className="text-zinc-400 font-medium mb-2">参考角色卡 ({characters.length})</div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {characters.map((c) => (
                    <label
                      key={c.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={activeSession.pinnedCharacterIds.includes(c.id)}
                        onChange={() => togglePinnedChar(c.id)}
                        className="accent-amber-500"
                      />
                      <span className="text-zinc-200 truncate">{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-zinc-400 font-medium mb-2">参考世界书 ({lorebooks.length})</div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {lorebooks.map((lb) => (
                    <label
                      key={lb.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={activeSession.pinnedLorebookIds.includes(lb.id)}
                        onChange={() => togglePinnedLb(lb.id)}
                        className="accent-amber-500"
                      />
                      <span className="text-zinc-200 truncate">{lb.name}</span>
                      <span className="text-[10px] text-zinc-500 ml-auto">{lb.entries.length} 条</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <div className="text-zinc-400 font-medium mb-2">参考预设 ({presets.length})</div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {presets.map((pr) => (
                    <label
                      key={pr.id}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-900/70 hover:bg-zinc-800 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={(activeSession.pinnedPresetIds || []).includes(pr.id)}
                        onChange={() => togglePinnedPreset(pr.id)}
                        className="accent-amber-500"
                      />
                      <span className="text-zinc-200 truncate">{pr.name}</span>
                      <span className="text-[10px] text-zinc-500 ml-auto">
                        {pr.isActive ? '当前激活 · ' : ''}
                        {pr.prompts.length} 条目
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Agent Profiles Editor Modal */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl h-[80vh] bg-zinc-950 border border-zinc-700 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-3 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-100 flex items-center gap-1.5">
                <MessageSquare className="w-4 h-4 text-sky-400" />
                Agent 专精预设管理（写卡器 / 世界书架构师 / 自定义预设）
              </span>
              <button onClick={() => setShowProfileModal(false)} className="text-zinc-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 flex min-h-0">
              <div className="w-60 border-r border-zinc-800 p-3 space-y-1.5 overflow-y-auto bg-zinc-900/30">
                <button
                  onClick={() =>
                    setEditingProfile({
                      id: '__new__',
                      name: '自定义写卡预设',
                      icon: '✨',
                      description: '导入或编写你的专属提示词与工具组合',
                      systemPrompt: '',
                      enabledToolGroups: ['characters', 'lorebooks'],
                      isBuiltin: false,
                      createdAt: '',
                      updatedAt: '',
                    })
                  }
                  className="w-full py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-medium flex items-center justify-center gap-1 mb-2"
                >
                  <Plus className="w-3.5 h-3.5" />
                  新建自定义预设
                </button>
                {profiles.map((p) => (
                  <div
                    key={p.id}
                    onClick={() => setEditingProfile(p)}
                    className={`px-2.5 py-2 rounded-lg cursor-pointer text-xs ${
                      editingProfile?.id === p.id
                        ? 'bg-sky-600/20 border border-sky-500/40 text-zinc-100'
                        : 'text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    <div className="font-medium truncate">
                      {p.icon} {p.name}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex-1 p-4 overflow-y-auto space-y-3 text-xs">
                {editingProfile && (
                  <>
                    <div className="flex gap-2">
                      <input
                        value={editingProfile.icon}
                        onChange={(e) => setEditingProfile({ ...editingProfile, icon: e.target.value })}
                        className="w-12 text-center py-1.5 rounded-lg bg-zinc-900 border border-zinc-800"
                      />
                      <input
                        value={editingProfile.name}
                        onChange={(e) => setEditingProfile({ ...editingProfile, name: e.target.value })}
                        className="flex-1 px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 font-semibold"
                      />
                      <button
                        onClick={handleSaveProfile}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium"
                      >
                        <Save className="w-3.5 h-3.5" />
                        保存
                      </button>
                      {!editingProfile.isBuiltin && editingProfile.id !== '__new__' && (
                        <button
                          onClick={() => handleDeleteProfile(editingProfile.id)}
                          className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    <input
                      value={editingProfile.description}
                      onChange={(e) => setEditingProfile({ ...editingProfile, description: e.target.value })}
                      placeholder="简介"
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200"
                    />

                    <div>
                      <div className="text-zinc-400 mb-1.5">允许调用的工具组</div>
                      <div className="flex flex-wrap gap-2">
                        {TOOL_GROUP_META.map((g) => (
                          <label
                            key={g.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={editingProfile.enabledToolGroups.includes(g.id)}
                              onChange={() => {
                                const has = editingProfile.enabledToolGroups.includes(g.id);
                                const next = has
                                  ? editingProfile.enabledToolGroups.filter((x) => x !== g.id)
                                  : [...editingProfile.enabledToolGroups, g.id];
                                setEditingProfile({ ...editingProfile, enabledToolGroups: next });
                              }}
                              className="accent-sky-500"
                            />
                            {g.label}
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="text-zinc-400 mb-1.5">专精系统提示词（可直接粘贴社区写卡器 / 世界书生成器提示词）</div>
                      <textarea
                        rows={12}
                        value={editingProfile.systemPrompt}
                        onChange={(e) => setEditingProfile({ ...editingProfile, systemPrompt: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-100 leading-relaxed"
                      />
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
