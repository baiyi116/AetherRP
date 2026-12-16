import React, { useEffect, useState } from 'react';
import {
  MessageSquare,
  Users,
  BookOpen,
  Sliders,
  Settings,
  Plus,
  Trash2,
  GitBranch,
  Sparkles,
  Code2,
  Puzzle,
  Bot,
  Search,
  Pencil,
  Check,
  X,
  Terminal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Maximize2,
  Minimize2,
  ArrowLeft,
} from 'lucide-react';
import type {
  CharacterCard,
  ChatMessage,
  ChatSession,
  Lorebook,
  ModelRouterConfig,
  Persona,
  PluginItem,
  Preset,
  QuickReplyItem,
  RegexRule,
  ScriptItem,
  UiThemeConfig,
} from './types';
import { api } from './api';
import { ChatView } from './components/ChatView';
import { CharacterManager } from './components/CharacterManager';
import { LorebookManager } from './components/LorebookManager';
import { PresetManager } from './components/PresetManager';
import { SettingsPanel } from './components/SettingsModal';
import { ScriptsManager } from './components/ScriptsManager';
import { PluginsManager } from './components/PluginsManager';
import { AgentPanel } from './components/AgentPanel';
import { LogsPanel } from './components/LogsPanel';
import { ThemeStudio } from './components/ThemeStudio';
import { applyUiThemeToDocument, resolveActiveTheme, useIsMobileLayout } from './utils/themeEngine';

type NavTab = 'chat' | 'agent' | 'characters' | 'lorebooks' | 'presets' | 'theme' | 'scripts' | 'plugins' | 'logs' | 'settings';

export default function App() {
  const [nav, setNav] = useState<NavTab>('chat');
  const [characters, setCharacters] = useState<CharacterCard[]>([]);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChat, setActiveChat] = useState<ChatSession | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lorebooks, setLorebooks] = useState<Lorebook[]>([]);
  const [presets, setPresets] = useState<Preset[]>([]);
  const [personas, setPersonas] = useState<Persona[]>([]);
  const [regexRules, setRegexRules] = useState<RegexRule[]>([]);
  const [quickReplies, setQuickReplies] = useState<QuickReplyItem[]>([]);
  const [routerConfig, setRouterConfig] = useState<ModelRouterConfig | null>(null);
  const [scripts, setScripts] = useState<ScriptItem[]>([]);
  const [scriptsMuted, setScriptsMuted] = useState(false);
  const [plugins, setPlugins] = useState<PluginItem[]>([]);
  const [chatSearch, setChatSearch] = useState('');
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameChatDraft, setRenameChatDraft] = useState('');
  const [themeConfig, setThemeConfig] = useState<UiThemeConfig | null>(null);
  const isMobileLayout = useIsMobileLayout(themeConfig?.deviceLayoutMode || 'auto');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aetherrp_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('aetherrp_right_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [overlayExpanded, setOverlayExpanded] = useState<boolean>(false);

  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aetherrp_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleRightSidebar = () => {
    setRightSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('aetherrp_right_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const loadAll = async () => {
    const [chars, chs, lbs, prs, pers, regs, qrs, router, scs, p2, pls, themes] = await Promise.all([
      api.listCharacters(),
      api.listChats(),
      api.listLorebooks(),
      api.listPresets(),
      api.listPersonas(),
      api.listRegex(),
      api.getQuickReplies(),
      api.getModelRouter(),
      api.listScripts(),
      api.getPhase2Config(),
      api.listPlugins(),
      api.getUiThemes().catch(() => null),
    ]);
    setCharacters(chars);
    setChats(chs);
    setLorebooks(lbs);
    setPresets(prs);
    setPersonas(pers);
    setRegexRules(regs);
    setQuickReplies(qrs);
    setRouterConfig(router);
    setScripts(scs);
    setScriptsMuted(Boolean(p2.scripts?.globalDisabled));
    setPlugins(pls);
    if (themes) setThemeConfig(themes);
  };

  const handleToggleScriptsMuted = async (muted: boolean) => {
    await api.setScriptsGlobalMute(muted);
    setScriptsMuted(muted);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const openChat = async (chatId: string) => {
    const data = await api.getChat(chatId);
    setActiveChat(data.chat);
    setMessages(data.messages);
    setNav('chat');
    setMobileDrawerOpen(false);
  };

  const handleStartChat = async (characterId: string, greetingIndex = 0) => {
    const res = await api.createChat({ characterId, greetingIndex });
    setChats((prev) => [res.chat, ...prev]);
    setActiveChat(res.chat);
    setMessages(res.messages);
    setNav('chat');
    setMobileDrawerOpen(false);
  };

  const handleDeleteChat = async (chatId: string, title?: string) => {
    if (!window.confirm(`确定删除对话「${title || '未命名对话'}」及其全部聊天记录吗？`)) return;
    await api.deleteChat(chatId);
    setChats((prev) => prev.filter((c) => c.id !== chatId));
    if (activeChat?.id === chatId) {
      setActiveChat(null);
      setMessages([]);
    }
  };

  const handleSaveRenameChat = async (chatId: string) => {
    const trimmed = renameChatDraft.trim();
    if (!trimmed) {
      setRenamingChatId(null);
      return;
    }
    const updated = await api.updateChat(chatId, { title: trimmed });
    setChats((prev) => prev.map((c) => (c.id === chatId ? updated : c)));
    if (activeChat?.id === chatId) setActiveChat(updated);
    setRenamingChatId(null);
  };

  const activeCharacter = activeChat ? characters.find((c) => c.id === activeChat.characterId) || null : null;

  useEffect(() => {
    applyUiThemeToDocument(
      resolveActiveTheme(themeConfig),
      nav === 'chat' ? activeCharacter?.id : null,
      isMobileLayout
    );
  }, [themeConfig, activeCharacter?.id, nav, isMobileLayout]);

  const leftNavGroups: Array<{
    group: string;
    items: Array<{ id: NavTab; label: string; icon: any }>;
  }> = [
    {
      group: '创作游玩',
      items: [{ id: 'chat', label: '对话空间', icon: MessageSquare }],
    },
    {
      group: '资产库',
      items: [
        { id: 'characters', label: `角色卡 (${characters.length})`, icon: Users },
        { id: 'lorebooks', label: `世界书 (${lorebooks.length})`, icon: BookOpen },
        { id: 'presets', label: `预设编排 (${presets.length})`, icon: Sliders },
      ],
    },
  ];

  const rightNavGroup: {
    group: string;
    items: Array<{ id: NavTab; label: string; icon: any }>;
  } = {
    group: '系统与框架',
    items: [
      { id: 'agent', label: 'Agent 管家', icon: Bot },
      {
        id: 'scripts',
        label: scriptsMuted ? `脚本 (${scripts.length} · 静音)` : `脚本管理 (${scripts.length})`,
        icon: Code2,
      },
      {
        id: 'plugins',
        label: `扩展插件 (${plugins.filter((p) => p.enabled).length}/${plugins.length})`,
        icon: Puzzle,
      },
      { id: 'theme', label: '外观主题 & CSS', icon: Palette },
      { id: 'logs', label: '运行日志 & 诊断', icon: Terminal },
      { id: 'settings', label: '模型路由 & 设置', icon: Settings },
    ],
  };

  const allNavGroups = [...leftNavGroups, rightNavGroup];
  const visibleLeftGroups = isMobileLayout ? allNavGroups : leftNavGroups;

  const showLeftSidebar = isMobileLayout ? mobileDrawerOpen : !sidebarCollapsed;
  const showRightSidebar = !isMobileLayout && !rightSidebarCollapsed;
  const activeNavMeta = allNavGroups.flatMap((g) => g.items).find((i) => i.id === nav);
  const activeNavLabel = activeNavMeta?.label || 'AetherRP';

  useEffect(() => {
    if (isMobileLayout || nav === 'chat') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const tag = (document.activeElement?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      setNav('chat');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileLayout, nav]);

  const renderPanelContent = (tab: NavTab) => {
    if (tab === 'characters') {
      return (
        <CharacterManager
          characters={characters}
          chats={chats}
          lorebooks={lorebooks}
          isMobileLayout={isMobileLayout}
          onRefresh={loadAll}
          onStartChat={handleStartChat}
          onOpenChat={openChat}
        />
      );
    }
    if (tab === 'lorebooks') {
      return (
        <LorebookManager
          lorebooks={lorebooks}
          characters={characters}
          personas={personas}
          chats={chats}
          isMobileLayout={isMobileLayout}
          onRefresh={loadAll}
        />
      );
    }
    if (tab === 'presets') return <PresetManager presets={presets} isMobileLayout={isMobileLayout} onRefresh={loadAll} />;
    if (tab === 'scripts') {
      return (
        <ScriptsManager
          scripts={scripts}
          characters={characters}
          presets={presets}
          globalMuted={scriptsMuted}
          isMobileLayout={isMobileLayout}
          onToggleGlobalMute={handleToggleScriptsMuted}
          onScriptsChanged={loadAll}
        />
      );
    }
    if (tab === 'plugins') {
      return (
        <PluginsManager
          plugins={plugins}
          characters={characters}
          presets={presets}
          isMobileLayout={isMobileLayout}
          onPluginsChanged={loadAll}
        />
      );
    }
    if (tab === 'agent') {
      return (
        <AgentPanel
          characters={characters}
          lorebooks={lorebooks}
          presets={presets}
          onPlatformMutated={loadAll}
        />
      );
    }
    if (tab === 'theme' && themeConfig) {
      return (
        <ThemeStudio
          themeConfig={themeConfig}
          characters={characters}
          isMobileLayout={isMobileLayout}
          onThemeConfigChanged={(next) => setThemeConfig(next)}
        />
      );
    }
    if (tab === 'logs') return <LogsPanel />;
    if (tab === 'settings' && routerConfig) {
      return (
        <SettingsPanel
          routerConfig={routerConfig}
          personas={personas}
          lorebooks={lorebooks}
          presets={presets}
          characters={characters}
          regexRules={regexRules}
          onRouterSaved={(saved) => setRouterConfig(saved)}
          onRefreshAll={loadAll}
        />
      );
    }
    return null;
  };

  return (
    <div
      className={`h-[100dvh] w-screen relative flex text-zinc-100 overflow-hidden ${
        isMobileLayout ? 'bg-black justify-center' : 'bg-zinc-950'
      }`}
    >
      {/* Mobile Drawer Backdrop */}
      {isMobileLayout && mobileDrawerOpen && (
        <div
          onClick={() => setMobileDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px]"
        />
      )}

      {/* Left Fixed Collapsible Sidebar (Desktop fixed overlay / Mobile slide-over drawer) */}
      {showLeftSidebar && (
        <aside
          className={
            isMobileLayout
              ? 'fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] border-r border-zinc-800 bg-zinc-900 shadow-2xl flex flex-col'
              : 'fixed inset-y-0 left-0 z-30 w-64 border-r border-zinc-800/80 bg-zinc-900/90 backdrop-blur-md shadow-2xl flex flex-col'
          }
        >
          <div className="px-4 py-3.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shrink-0">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold tracking-tight text-zinc-100 truncate">AetherRP</div>
                <div className="text-[10px] text-indigo-300/90 truncate">v1.2 · 开放式 RP 框架</div>
              </div>
            </div>
            <button
              onClick={() => (isMobileLayout ? setMobileDrawerOpen(false) : toggleSidebar())}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition"
              title={isMobileLayout ? '关闭导航抽屉' : '收起左侧边栏'}
            >
              {isMobileLayout ? <X className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          {/* Left Nav Groups */}
          <nav className="p-2.5 space-y-3 border-b border-zinc-800/80 overflow-y-auto max-h-[54vh]">
            {visibleLeftGroups.map((g) => (
              <div key={g.group} className="space-y-0.5">
                <div className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                  {g.group}
                </div>
                {g.items.map((item) => {
                  const Icon = item.icon;
                  const active = nav === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setNav(item.id);
                        if (isMobileLayout) setMobileDrawerOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 sm:py-1.5 rounded-xl text-xs font-medium transition-colors ${
                        active ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-zinc-800/80'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

        {/* Recent Chats & Branches */}
        <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
          <div className="flex items-center justify-between px-2 py-1">
            <span className="text-[11px] font-medium text-zinc-400">最近对话 / 分支</span>
            {characters.length > 0 && (
              <button
                onClick={() => setNav('characters')}
                className="text-zinc-400 hover:text-zinc-100"
                title="从角色卡开启新对话"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {chats.length > 0 && (
            <div className="relative px-1">
              <Search className="w-3 h-3 text-zinc-500 absolute left-3 top-2" />
              <input
                value={chatSearch}
                onChange={(e) => setChatSearch(e.target.value)}
                placeholder="搜索对话或角色..."
                className="w-full pl-7 pr-2 py-1 rounded-lg bg-zinc-950/70 border border-zinc-800 text-[11px] text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          )}

          {chats.length === 0 ? (
            <div className="text-xs text-zinc-500 px-2 py-4 text-center">
              暂无对话，先去「角色卡」导入一张 SillyTavern 卡片吧
            </div>
          ) : (
            chats
              .filter((ch) => {
                const q = chatSearch.trim().toLowerCase();
                if (!q) return true;
                const char = characters.find((c) => c.id === ch.characterId);
                return ch.title.toLowerCase().includes(q) || (char?.name || '').toLowerCase().includes(q);
              })
              .map((ch) => {
                const char = characters.find((c) => c.id === ch.characterId);
                const isSelected = activeChat?.id === ch.id && nav === 'chat';
                const isRenaming = renamingChatId === ch.id;
                return (
                  <div
                    key={ch.id}
                    onClick={() => !isRenaming && openChat(ch.id)}
                    className={`group flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl cursor-pointer text-xs transition-colors ${
                      isSelected ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      {isRenaming ? (
                        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                          <input
                            autoFocus
                            value={renameChatDraft}
                            onChange={(e) => setRenameChatDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveRenameChat(ch.id);
                              if (e.key === 'Escape') setRenamingChatId(null);
                            }}
                            className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-zinc-950 border border-indigo-500 text-xs text-zinc-100 focus:outline-none"
                          />
                          <button
                            onClick={() => handleSaveRenameChat(ch.id)}
                            className="p-0.5 rounded text-emerald-400 hover:bg-zinc-700"
                            title="保存标题"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button
                            onClick={() => setRenamingChatId(null)}
                            className="p-0.5 rounded text-zinc-400 hover:bg-zinc-700"
                            title="取消"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center gap-1.5 truncate font-medium">
                            {ch.parentChatId && <GitBranch className="w-3 h-3 text-amber-400 shrink-0" />}
                            <span className="truncate">{ch.title}</span>
                          </div>
                          {char && <div className="text-[10px] text-zinc-500 truncate mt-0.5">{char.name}</div>}
                        </>
                      )}
                    </div>
                    {!isRenaming && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRenamingChatId(ch.id);
                            setRenameChatDraft(ch.title);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-indigo-300"
                          title="重命名对话"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteChat(ch.id, ch.title);
                          }}
                          className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700 text-zinc-400 hover:text-rose-400"
                          title="删除对话"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
          )}
        </div>
      </aside>
      )}

      {/* Desktop Left Edge Expand Button */}
      {!isMobileLayout && sidebarCollapsed && (
        <button
          onClick={toggleSidebar}
          className="fixed top-3 left-3 z-30 p-2 rounded-xl bg-zinc-900/90 hover:bg-indigo-600 border border-zinc-700/80 text-zinc-200 hover:text-white shadow-lg transition"
          title="展开左侧栏（创作游玩 / 资产库 / 最近对话）"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      )}

      {/* Desktop Right Fixed Collapsible Sidebar (System & Framework) */}
      {showRightSidebar && (
        <aside className="fixed inset-y-0 right-0 z-30 w-60 border-l border-zinc-800/80 bg-zinc-900/90 backdrop-blur-md shadow-2xl flex flex-col">
          <div className="px-4 py-3.5 border-b border-zinc-800/80 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-wide text-zinc-100 truncate">{rightNavGroup.group}</div>
              <div className="text-[10px] text-zinc-500 truncate">管理面板覆盖展开，不打断对话</div>
            </div>
            <button
              onClick={toggleRightSidebar}
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition shrink-0"
              title="收起右侧边栏"
            >
              <PanelRightClose className="w-4 h-4" />
            </button>
          </div>
          <nav className="p-2.5 space-y-1 flex-1 overflow-y-auto">
            {rightNavGroup.items.map((item) => {
              const Icon = item.icon;
              const active = nav === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setNav(active ? 'chat' : item.id)}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium transition-colors ${
                    active ? 'bg-indigo-600 text-white' : 'text-zinc-300 hover:bg-zinc-800/80'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
          {nav !== 'chat' && (
            <div className="p-2.5 border-t border-zinc-800/80">
              <button
                onClick={() => setNav('chat')}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 hover:bg-indigo-600 text-xs font-medium text-zinc-100 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                返回对话空间
              </button>
            </div>
          )}
        </aside>
      )}

      {/* Desktop Right Edge Expand Button */}
      {!isMobileLayout && rightSidebarCollapsed && (
        <button
          onClick={toggleRightSidebar}
          className="fixed top-3 right-3 z-30 p-2 rounded-xl bg-zinc-900/90 hover:bg-indigo-600 border border-zinc-700/80 text-zinc-200 hover:text-white shadow-lg transition"
          title="展开右侧栏（系统与框架）"
        >
          <PanelRightOpen className="w-4 h-4" />
        </button>
      )}

      {/* Main Centered Content Stage (Fixed horizontally in center on desktop; standard mobile phone frame on portrait) */}
      <main
        className={
          isMobileLayout
            ? 'w-full max-w-[440px] mx-auto h-full relative flex flex-col overflow-hidden bg-zinc-950 border-x border-zinc-900 shadow-2xl'
            : 'w-full max-w-[1040px] mx-auto h-full relative flex flex-col overflow-visible border-x border-zinc-800/60 bg-zinc-950 shadow-2xl'
        }
      >
        {isMobileLayout && !(nav === 'chat' && activeChat && activeCharacter) && (
          <div className="shrink-0 flex items-center gap-2.5 px-3 py-2.5 border-b border-zinc-800/80 bg-zinc-900/80 backdrop-blur">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="p-2 rounded-xl bg-zinc-800 hover:bg-indigo-600 text-zinc-100 transition"
              title="打开导航菜单"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
            <span className="text-sm font-semibold text-zinc-100 truncate">{activeNavLabel}</span>
          </div>
        )}

        <div className={`flex-1 min-h-0 min-w-0 relative ${isMobileLayout ? 'overflow-hidden' : 'overflow-visible'}`}>
          {/* Base Layer: ChatView stays mounted on desktop even when opening asset/system panels */}
          {(!isMobileLayout || nav === 'chat') && activeChat && activeCharacter && (
            <ChatView
              chat={activeChat}
              character={activeCharacter}
              characters={characters}
              messages={messages}
              presets={presets}
              personas={personas}
              lorebooks={lorebooks}
              regexRules={regexRules}
              quickReplies={quickReplies}
              isMobileLayout={isMobileLayout}
              sidebarCollapsed={isMobileLayout ? true : false}
              onToggleSidebar={isMobileLayout ? () => setMobileDrawerOpen(true) : toggleSidebar}
              onQuickRepliesChange={setQuickReplies}
              onMessagesChange={setMessages}
              onChatUpdated={(u) => {
                setActiveChat(u);
                setChats((prev) => prev.map((c) => (c.id === u.id ? u : c)));
              }}
              onBranchCreated={(newChat, newMsgs) => {
                setChats((prev) => [newChat, ...prev]);
                setActiveChat(newChat);
                setMessages(newMsgs);
              }}
              scriptsMuted={scriptsMuted}
              onToggleScriptsMuted={handleToggleScriptsMuted}
              plugins={plugins}
              onPluginStorageSynced={(pluginId, storageData) =>
                setPlugins((prev) => prev.map((p) => (p.id === pluginId ? { ...p, storageData } : p)))
              }
              onPresetUpdated={(updatedPreset) =>
                setPresets((prev) => prev.map((p) => (p.id === updatedPreset.id ? updatedPreset : p)))
              }
              onRefreshAll={loadAll}
            />
          )}

          {(!isMobileLayout || nav === 'chat') && (!activeChat || !activeCharacter) && (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center">
                <Sparkles className="w-7 h-7 text-indigo-400" />
              </div>
              <h1 className="text-xl font-bold text-zinc-100">欢迎来到 AetherRP</h1>
              <p className="text-sm text-zinc-400 max-w-md leading-relaxed">
                你可以直接导入 SillyTavern 的 PNG/JSON 角色卡、世界书、预设与正则，在右侧「模型路由 &amp; 设置」填入 Gemini 或中转 API Key 即可开聊。
              </p>
              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={() => setNav('characters')}
                  className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  导入 SillyTavern 角色卡
                </button>
                <button
                  onClick={() => setNav('settings')}
                  className="px-4 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium"
                >
                  配置 Gemini / 副手模型
                </button>
              </div>
            </div>
          )}

          {/* Mobile: render non-chat panel directly */}
          {isMobileLayout && nav !== 'chat' && renderPanelContent(nav)}

          {/* Desktop: render non-chat panel as an overlay workspace above ChatView (ChatView stays alive underneath) */}
          {!isMobileLayout && nav !== 'chat' && (
            <div
              className={
                overlayExpanded
                  ? 'fixed inset-3 z-40 rounded-2xl border border-zinc-700/80 bg-zinc-950 shadow-2xl flex flex-col overflow-hidden'
                  : 'absolute inset-0 z-40 bg-zinc-950/98 backdrop-blur-md flex flex-col overflow-hidden'
              }
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-zinc-800/90 bg-zinc-900/90">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    onClick={() => setNav('chat')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800 hover:bg-indigo-600 text-xs font-medium text-zinc-100 transition-colors shrink-0"
                    title="返回对话空间 (Esc)"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    返回对话
                  </button>
                  <span className="text-xs font-semibold text-zinc-200 truncate">{activeNavLabel}</span>
                  {activeChat && (
                    <span className="text-[11px] text-zinc-500 truncate hidden sm:inline">
                      · 对话后台保活中
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => setOverlayExpanded((v) => !v)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800/80 hover:bg-zinc-700 text-[11px] text-zinc-300 transition-colors"
                    title={overlayExpanded ? '还原居中宽度' : '全屏展开面板'}
                  >
                    {overlayExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    {overlayExpanded ? '居中' : '全屏'}
                  </button>
                  <button
                    onClick={() => setNav('chat')}
                    className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
                    title="关闭面板"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="flex-1 min-h-0 min-w-0 overflow-hidden">{renderPanelContent(nav)}</div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
