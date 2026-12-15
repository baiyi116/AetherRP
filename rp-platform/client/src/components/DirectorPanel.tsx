import React, { useEffect, useState } from 'react';
import {
  Clapperboard,
  Clock,
  Sparkles,
  Lock,
  Unlock,
  X,
  Plus,
  Trash2,
  Save,
  ListChecks,
  BrainCircuit,
  Compass,
  RefreshCw,
  Wand2,
  ShieldCheck,
  Search,
  Globe,
  Heart,
} from 'lucide-react';
import type { ChatDirectorState, OutlineNode, Phase2Config } from '../types';
import { api } from '../api';

interface Props {
  chatId: string;
  refreshSignal: number;
  onClose: () => void;
}

export const DirectorPanel: React.FC<Props> = ({ chatId, refreshSignal, onClose }) => {
  const [tab, setTab] = useState<'nudge' | 'outline' | 'thinking' | 'guard'>('nudge');
  const [state, setState] = useState<ChatDirectorState | null>(null);
  const [cfg, setCfg] = useState<Phase2Config | null>(null);
  const [nudgeOptions, setNudgeOptions] = useState<Array<{ style: string; title: string; instruction: string }>>([]);
  const [loadingNudges, setLoadingNudges] = useState(false);
  const [syncingClock, setSyncingClock] = useState(false);
  const [workingOutline, setWorkingOutline] = useState(false);
  const [outlineAiInput, setOutlineAiInput] = useState('');
  const [analyzingPrefs, setAnalyzingPrefs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchingWeb, setSearchingWeb] = useState(false);
  const [searchResults, setSearchResults] = useState<Array<{ title: string; url: string; snippet: string }>>([]);
  const [notice, setNotice] = useState<string | null>(null);

  // Manual outline add form
  const [newArcTitle, setNewArcTitle] = useState('');
  const [newArcDesc, setNewArcDesc] = useState('');

  const loadAll = async () => {
    try {
      const [st, p2] = await Promise.all([api.getDirectorState(chatId), api.getPhase2Config()]);
      setState(st);
      setCfg(p2);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, [chatId, refreshSignal]);

  const handleSaveState = async (override?: Partial<ChatDirectorState>) => {
    if (!state) return;
    const saved = await api.saveDirectorState(chatId, override || state);
    setState(saved);
    setNotice('导演控制台状态已保存');
  };

  const handleSaveCfg = async () => {
    if (!cfg) return;
    const saved = await api.savePhase2Config(cfg);
    setCfg(saved);
    setNotice('思维链与导演引擎全局配置已保存');
  };

  const handleGenerateNudges = async () => {
    setLoadingNudges(true);
    setNotice('正在请副手导演构思 3 个短期剧情导向...');
    try {
      const res = await api.generatePlotNudges(chatId);
      setNudgeOptions(res.options);
      setNotice('已生成 3 个短期导向灵感，点击任意卡片即可应用（将持续指导未来几轮）');
    } catch (e: any) {
      setNotice(`生成失败: ${e.message}`);
    } finally {
      setLoadingNudges(false);
    }
  };

  const handleSyncClock = async () => {
    setSyncingClock(true);
    try {
      const res = await api.syncWorldClock(chatId);
      setState((prev) => (prev ? { ...prev, worldClock: res.worldClock } : prev));
      setNotice('已根据最新剧情同步权威时间与场景');
    } catch (e: any) {
      setNotice(`同步失败: ${e.message}`);
    } finally {
      setSyncingClock(false);
    }
  };

  const handleAiOutline = async (mode: 'generate' | 'revise') => {
    setWorkingOutline(true);
    setNotice(mode === 'generate' ? '正在请副手编剧生成双层活体大纲...' : '正在按你的要求修改/重修大纲...');
    try {
      const saved =
        mode === 'generate'
          ? await api.generateOutline(chatId, outlineAiInput)
          : await api.reviseOutline(chatId, outlineAiInput);
      setState(saved);
      setOutlineAiInput('');
      setNotice(mode === 'generate' ? '已生成全新六维进度与宏观分幕大纲！' : '大纲已按要求重修并保存！');
    } catch (e: any) {
      setNotice(`大纲操作失败: ${e.message}`);
    } finally {
      setWorkingOutline(false);
    }
  };

  const handleRollOutline = async () => {
    setWorkingOutline(true);
    try {
      const res = await api.rollLiveOutline(chatId);
      setState((prev) => (prev ? { ...prev, liveOutline: res.liveOutline } : prev));
      setNotice('已根据最新对话滚动更新六维进度仪表盘');
    } catch (e: any) {
      setNotice(`滚动更新失败: ${e.message}`);
    } finally {
      setWorkingOutline(false);
    }
  };

  if (!state || !cfg) {
    return (
      <div className="w-full h-full bg-zinc-900/80 flex items-center justify-center text-xs text-zinc-500">
        正在加载导演控制台...
      </div>
    );
  }

  return (
    <div className="w-full h-full bg-zinc-900/80 flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clapperboard className="w-4 h-4 text-amber-400" />
          <span className="text-sm font-semibold text-zinc-100">导演控制台</span>
        </div>
        <button onClick={onClose} className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 p-2 border-b border-zinc-800 text-[11px]">
        <button
          onClick={() => setTab('nudge')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'nudge' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Compass className="w-3.5 h-3.5" /> 导向
        </button>
        <button
          onClick={() => setTab('outline')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'outline' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ListChecks className="w-3.5 h-3.5" /> 大纲
        </button>
        <button
          onClick={() => setTab('thinking')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'thinking' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <BrainCircuit className="w-3.5 h-3.5" /> 思维链
        </button>
        <button
          onClick={() => setTab('guard')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'guard' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" /> 卫士/联网
        </button>
      </div>

      {notice && (
        <div className="mx-3 mt-2.5 text-[11px] px-2.5 py-2 rounded-lg bg-amber-950/50 border border-amber-500/30 text-amber-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="shrink-0 text-amber-300 hover:text-white">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
        {tab === 'nudge' && (
          <>
            {/* Authoritative World Clock & Scene */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Clock className="w-3.5 h-3.5 text-sky-400" /> 权威时间与场景锚点
                </span>
                <div className="flex items-center gap-1">
                  <button
                    onClick={handleSyncClock}
                    disabled={syncingClock}
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[11px] text-sky-300 disabled:opacity-40"
                    title="由副手模型根据最新剧情自动同步"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingClock ? 'animate-spin' : ''}`} /> 同步
                  </button>
                  <button
                    onClick={() =>
                      setState({
                        ...state,
                        worldClock: { ...state.worldClock, locked: !state.worldClock.locked },
                      })
                    }
                    className={`p-1 rounded border ${
                      state.worldClock.locked
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400'
                    }`}
                    title={state.worldClock.locked ? '已锁定（禁止后台自动改时间地点）' : '未锁定'}
                  >
                    {state.worldClock.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={state.worldClock.date}
                  onChange={(e) =>
                    setState({ ...state, worldClock: { ...state.worldClock, date: e.target.value } })
                  }
                  placeholder="日期（如 2025年6月5日）"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
                <input
                  value={state.worldClock.time}
                  onChange={(e) =>
                    setState({ ...state, worldClock: { ...state.worldClock, time: e.target.value } })
                  }
                  placeholder="时间（如 07:45）"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
                <input
                  value={state.worldClock.location}
                  onChange={(e) =>
                    setState({ ...state, worldClock: { ...state.worldClock, location: e.target.value } })
                  }
                  placeholder="当前精确地点"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
                <input
                  value={state.worldClock.weather}
                  onChange={(e) =>
                    setState({ ...state, worldClock: { ...state.worldClock, weather: e.target.value } })
                  }
                  placeholder="天气/光线氛围"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
              </div>
              <input
                value={state.worldClock.presentCharacters.join('、')}
                onChange={(e) =>
                  setState({
                    ...state,
                    worldClock: {
                      ...state.worldClock,
                      presentCharacters: e.target.value
                        .split(/[、,，\s]+/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                    },
                  })
                }
                placeholder="当前在场人物（用顿号或逗号隔开）"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
              />
            </div>

            {/* Short-Term Plot Guidance (持续指导未来 3~8 轮) */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-zinc-200">短期剧情导向（近 3~8 轮）</div>
                  <div className="text-[10px] text-zinc-500">持续生效直到你主动修改；AI 帮答请直接点输入框上方按钮</div>
                </div>
                <button
                  onClick={handleGenerateNudges}
                  disabled={loadingNudges}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[11px] disabled:opacity-40 shrink-0"
                >
                  <Sparkles className={`w-3 h-3 ${loadingNudges ? 'animate-spin' : ''}`} />
                  {loadingNudges ? '构思中...' : 'AI 给 3 个灵感'}
                </button>
              </div>

              {nudgeOptions.length > 0 && (
                <div className="space-y-1.5">
                  {nudgeOptions.map((opt, idx) => (
                    <button
                      key={idx}
                      onClick={() => handleSaveState({ shortTermGuidance: `${opt.title}：${opt.instruction}` })}
                      className="w-full text-left p-2.5 rounded-lg bg-zinc-900 hover:bg-amber-950/30 border border-zinc-800 hover:border-amber-500/40 transition-colors space-y-0.5"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                          {opt.style}
                        </span>
                        <span className="font-medium text-zinc-100">{opt.title}</span>
                      </div>
                      <div className="text-[11px] text-zinc-400 leading-relaxed">{opt.instruction}</div>
                    </button>
                  ))}
                </div>
              )}

              <textarea
                rows={2}
                value={state.shortTermGuidance}
                onChange={(e) => setState({ ...state, shortTermGuidance: e.target.value })}
                placeholder="例如：这几轮先通过日常相处拉近距离，慢慢引出旧乐队的回忆，先别急着摊牌..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
              />
            </div>

            {/* Temporary Director Instruction (One-shot) */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-zinc-200">临时导演指令（单轮转折/事件）</span>
                <label className="flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={state.tempDirectiveOnce}
                    onChange={(e) => setState({ ...state, tempDirectiveOnce: e.target.checked })}
                    className="accent-amber-500"
                  />
                  仅本轮生效（用完清空）
                </label>
              </div>
              <textarea
                rows={2}
                value={state.tempDirective}
                onChange={(e) => setState({ ...state, tempDirective: e.target.value })}
                placeholder="例如：窗外突然下起大雨，停电了，气氛变得微妙..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
              />
            </div>

            <button
              onClick={() => handleSaveState()}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-medium"
            >
              <Save className="w-3.5 h-3.5" /> 保存导向与时钟
            </button>
          </>
        )}

        {tab === 'outline' && (
          <>
            {/* AI Outline Generator / Reviser */}
            <div className="bg-indigo-950/30 border border-indigo-500/30 rounded-xl p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-200">
                <Wand2 className="w-3.5 h-3.5 text-indigo-400" /> AI 生成 / 修改双层活体大纲
              </div>
              <textarea
                rows={2}
                value={outlineAiInput}
                onChange={(e) => setOutlineAiInput(e.target.value)}
                placeholder="输入大纲期望或修改意见（例：走先日常后悬疑的路线；或把第三幕改成雨夜重逢）..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 text-zinc-200"
              />
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => handleAiOutline('generate')}
                  disabled={workingOutline}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium disabled:opacity-40"
                >
                  {workingOutline ? '处理中...' : 'AI 生成全新大纲'}
                </button>
                <button
                  onClick={() => handleAiOutline('revise')}
                  disabled={workingOutline}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-indigo-200 text-[11px] font-medium disabled:opacity-40"
                >
                  AI 按指令重修大纲
                </button>
                <button
                  onClick={handleRollOutline}
                  disabled={workingOutline}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-emerald-300 text-[11px] disabled:opacity-40"
                  title="根据最新对话滚动更新六维进度"
                >
                  滚动进度
                </button>
              </div>
            </div>

            {/* Layer 1: 狐构式 6D Live Outline Dashboard */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="font-semibold text-zinc-200">实时六维进度仪表盘</div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={state.liveOutline.currentStage}
                  onChange={(e) =>
                    setState({ ...state, liveOutline: { ...state.liveOutline, currentStage: e.target.value } })
                  }
                  placeholder="#当前阶段"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
                <input
                  value={state.liveOutline.nextStage}
                  onChange={(e) =>
                    setState({ ...state, liveOutline: { ...state.liveOutline, nextStage: e.target.value } })
                  }
                  placeholder="#下一阶段"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
              </div>
              <input
                value={state.liveOutline.mainProgress}
                onChange={(e) =>
                  setState({ ...state, liveOutline: { ...state.liveOutline, mainProgress: e.target.value } })
                }
                placeholder="#主线进度（一句话概括）"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
              />
              <input
                value={state.liveOutline.completedEvents}
                onChange={(e) =>
                  setState({ ...state, liveOutline: { ...state.liveOutline, completedEvents: e.target.value } })
                }
                placeholder="#已完成事件（用 • 分隔）"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
              />
              <input
                value={state.liveOutline.foreshadowing}
                onChange={(e) =>
                  setState({ ...state, liveOutline: { ...state.liveOutline, foreshadowing: e.target.value } })
                }
                placeholder="#伏笔状态（如：怀表秘密(已埋设)）"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
              />
              <textarea
                rows={2}
                value={state.liveOutline.plotDirection}
                onChange={(e) =>
                  setState({ ...state, liveOutline: { ...state.liveOutline, plotDirection: e.target.value } })
                }
                placeholder="#剧情走向（1-2句自然发展预期）"
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
              />
            </div>

            {/* Pacing, Tone, POV */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="font-semibold text-zinc-200">节奏与基调</div>
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { id: 'slow', label: '慢热细腻' },
                  { id: 'normal', label: '自然均衡' },
                  { id: 'fast', label: '紧凑明快' },
                  { id: 'climax', label: '高潮爆发' },
                ].map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setState({ ...state, pacing: p.id as any })}
                    className={`py-1.5 rounded-lg border text-[11px] ${
                      state.pacing === p.id
                        ? 'bg-amber-600/25 border-amber-500/50 text-amber-200 font-medium'
                        : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={state.tone}
                  onChange={(e) => setState({ ...state, tone: e.target.value })}
                  placeholder="氛围基调"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
                <input
                  value={state.povRule}
                  onChange={(e) => setState({ ...state, povRule: e.target.value })}
                  placeholder="叙事视角"
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
              </div>
            </div>

            {/* Layer 2: Macro Outline Arcs */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="font-semibold text-zinc-200">宏观分幕蓝图 ({state.outline.length})</div>
              <div className="space-y-1.5">
                <input
                  value={newArcTitle}
                  onChange={(e) => setNewArcTitle(e.target.value)}
                  placeholder="手动新增分幕标题..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                />
                <div className="flex gap-1.5">
                  <input
                    value={newArcDesc}
                    onChange={(e) => setNewArcDesc(e.target.value)}
                    placeholder="核心目标或悬念钩子..."
                    className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                  />
                  <button
                    onClick={() => {
                      if (!newArcTitle.trim()) return;
                      const node: OutlineNode = {
                        id: `arc_${Date.now()}`,
                        title: newArcTitle.trim(),
                        description: newArcDesc.trim(),
                        status: state.outline.some((o) => o.status === 'active') ? 'pending' : 'active',
                      };
                      setState({ ...state, outline: [...state.outline, node] });
                      setNewArcTitle('');
                      setNewArcDesc('');
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                {state.outline.map((arc) => (
                  <div key={arc.id} className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-zinc-100">{arc.title}</span>
                      <div className="flex items-center gap-1">
                        <select
                          value={arc.status}
                          onChange={(e) =>
                            setState({
                              ...state,
                              outline: state.outline.map((o) =>
                                o.id === arc.id ? { ...o, status: e.target.value as any } : o
                              ),
                            })
                          }
                          className={`text-[10px] rounded px-1.5 py-0.5 border ${
                            arc.status === 'active'
                              ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                              : arc.status === 'done'
                              ? 'bg-zinc-800 border-zinc-700 text-zinc-500'
                              : arc.status === 'diverged'
                              ? 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                              : 'bg-zinc-950 border-zinc-700 text-zinc-300'
                          }`}
                        >
                          <option value="pending">待开始</option>
                          <option value="active">当前幕</option>
                          <option value="done">已完成</option>
                          <option value="diverged">已偏离</option>
                        </select>
                        <button
                          onClick={() =>
                            setState({ ...state, outline: state.outline.filter((o) => o.id !== arc.id) })
                          }
                          className="text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {arc.description && <div className="text-[11px] text-zinc-400">{arc.description}</div>}
                  </div>
                ))}
              </div>
            </div>

            <button
              onClick={() => handleSaveState()}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-medium"
            >
              <Save className="w-3.5 h-3.5" /> 保存活体大纲与节奏
            </button>
          </>
        )}

        {tab === 'thinking' && (
          <>
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div className="font-semibold text-zinc-200">思维链运行模式（四选一）</div>
              <div className="space-y-1.5">
                {[
                  {
                    id: 'native',
                    label: '模型原生思维链',
                    desc: '交由 Gemini / DeepSeek 等模型自带的原生 Thinking 处理',
                  },
                  {
                    id: 'custom_cot',
                    label: '主模型自定义可控思维链',
                    desc: '主模型在正文前按你的清单输出 <think_director> 思考步骤并折叠',
                  },
                  {
                    id: 'pre_turn_judge',
                    label: '独立前置裁判（推荐）',
                    desc: '开拍前由独立副手模型按清单推演《行动蓝图》喂给主模型，主模型专心写高文笔正文',
                  },
                  {
                    id: 'director_only',
                    label: '纯净正文模式（关闭所有思维链）',
                    desc: '不输出思维链也不跑前置裁判，极速直出剧情正文',
                  },
                ].map((m) => (
                  <label
                    key={m.id}
                    className={`flex items-start gap-2 p-2.5 rounded-lg border cursor-pointer ${
                      cfg.thinking.mode === m.id
                        ? 'bg-indigo-600/15 border-indigo-500/40 text-zinc-100'
                        : 'bg-zinc-900/60 border-zinc-800 text-zinc-400'
                    }`}
                  >
                    <input
                      type="radio"
                      checked={cfg.thinking.mode === m.id}
                      onChange={() => setCfg({ ...cfg, thinking: { ...cfg.thinking, mode: m.id as any } })}
                      className="mt-0.5 accent-indigo-500"
                    />
                    <div>
                      <div className="font-medium text-zinc-200">{m.label}</div>
                      <div className="text-[11px] text-zinc-500">{m.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              {cfg.thinking.mode !== 'native' && (
                <div className="pt-2 border-t border-zinc-800 space-y-2">
                  <label className="flex items-center justify-between cursor-pointer">
                    <div>
                      <div className="text-zinc-200 font-medium">尝试关闭/压低 LLM 原生思维链</div>
                      <div className="text-[11px] text-zinc-500">避免主模型思考两遍变慢（可自定义渠道参数）</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={cfg.thinking.suppressNativeInCustomMode}
                      onChange={(e) =>
                        setCfg({
                          ...cfg,
                          thinking: { ...cfg.thinking, suppressNativeInCustomMode: e.target.checked },
                        })
                      }
                      className="accent-indigo-500"
                    />
                  </label>
                  {cfg.thinking.suppressNativeInCustomMode && (
                    <input
                      value={cfg.thinking.customSuppressBodyJson || ''}
                      onChange={(e) =>
                        setCfg({
                          ...cfg,
                          thinking: { ...cfg.thinking, customSuppressBodyJson: e.target.value },
                        })
                      }
                      placeholder='留空自动适配；自定义 JSON 例: {"thinking":{"type":"disabled"}}'
                      className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 font-mono text-[11px] text-zinc-200"
                    />
                  )}
                </div>
              )}

              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-zinc-200 font-medium">回复后后台自动同步世界时钟</div>
                    <div className="text-[11px] text-zinc-500">副手异步推进时间与地点（锁定后不改）</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={cfg.director.autoUpdateClockAfterReply}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        director: { ...cfg.director, autoUpdateClockAfterReply: e.target.checked },
                      })
                    }
                    className="accent-amber-500"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-zinc-200 font-medium">回复后后台自动滚动六维大纲</div>
                    <div className="text-[11px] text-zinc-500">副手异步记录主线进度与伏笔，不污染正文</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={cfg.director.autoUpdateOutlineAfterReply}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        director: { ...cfg.director, autoUpdateOutlineAfterReply: e.target.checked },
                      })
                    }
                    className="accent-emerald-500"
                  />
                </label>
              </div>
            </div>

            {state.lastJudgeNote && (
              <div className="bg-zinc-950/80 border border-indigo-500/30 rounded-xl p-3 space-y-1">
                <div className="text-[11px] font-semibold text-indigo-300">最近一轮前置裁判蓝图</div>
                <div className="text-[11px] text-zinc-300 whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto">
                  {state.lastJudgeNote}
                </div>
              </div>
            )}

            {/* Custom CoT / Judge Steps Builder */}
            {(cfg.thinking.mode === 'custom_cot' || cfg.thinking.mode === 'pre_turn_judge') && (
              <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-200">裁判 / 思维链检查清单</span>
                  <button
                    onClick={() =>
                      setCfg({
                        ...cfg,
                        thinking: {
                          ...cfg.thinking,
                          customSteps: [
                            ...cfg.thinking.customSteps,
                            {
                              id: `step_${Date.now()}`,
                              name: '新检查步骤',
                              instruction: '在此填写本步要求核对的内容...',
                              enabled: true,
                            },
                          ],
                        },
                      })
                    }
                    className="flex items-center gap-1 px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px]"
                  >
                    <Plus className="w-3 h-3" /> 新增步骤
                  </button>
                </div>

                {cfg.thinking.customSteps.map((st, idx) => (
                  <div key={st.id} className="bg-zinc-900/70 border border-zinc-800 rounded-lg p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="checkbox"
                          checked={st.enabled}
                          onChange={(e) => {
                            const next = [...cfg.thinking.customSteps];
                            next[idx] = { ...st, enabled: e.target.checked };
                            setCfg({ ...cfg, thinking: { ...cfg.thinking, customSteps: next } });
                          }}
                          className="accent-indigo-500"
                        />
                        <input
                          value={st.name}
                          onChange={(e) => {
                            const next = [...cfg.thinking.customSteps];
                            next[idx] = { ...st, name: e.target.value };
                            setCfg({ ...cfg, thinking: { ...cfg.thinking, customSteps: next } });
                          }}
                          className="bg-transparent font-medium text-zinc-100 focus:outline-none border-b border-transparent focus:border-indigo-500 flex-1"
                        />
                      </div>
                      <button
                        onClick={() =>
                          setCfg({
                            ...cfg,
                            thinking: {
                              ...cfg.thinking,
                              customSteps: cfg.thinking.customSteps.filter((x) => x.id !== st.id),
                            },
                          })
                        }
                        className="text-zinc-500 hover:text-rose-400"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={st.instruction}
                      onChange={(e) => {
                        const next = [...cfg.thinking.customSteps];
                        next[idx] = { ...st, instruction: e.target.value };
                        setCfg({ ...cfg, thinking: { ...cfg.thinking, customSteps: next } });
                      }}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded p-1.5 text-[11px] text-zinc-300"
                    />
                  </div>
                ))}
              </div>
            )}

            <button
              onClick={handleSaveCfg}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              <Save className="w-3.5 h-3.5" /> 保存前置裁判与思维链配置
            </button>
          </>
        )}

        {tab === 'guard' && (
          <>
            {/* 1. Hybrid Static + Dynamic Anti-Slop ("杀八股") */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> 动静结合「杀八股」卫士
                </span>
                <input
                  type="checkbox"
                  checked={cfg.antiSlop.enabled}
                  onChange={(e) => setCfg({ ...cfg, antiSlop: { ...cfg.antiSlop, enabled: e.target.checked } })}
                  className="accent-emerald-500"
                />
              </div>

              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">
                  静态基础提示词（可自定义，留空即关闭静态层）
                </label>
                <textarea
                  rows={3}
                  value={cfg.antiSlop.staticPrompt}
                  onChange={(e) => setCfg({ ...cfg, antiSlop: { ...cfg.antiSlop, staticPrompt: e.target.value } })}
                  placeholder="留空则不注入静态提示，仅靠动态高频词监控..."
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
                />
              </div>

              <label className="flex items-center justify-between cursor-pointer">
                <div>
                  <div className="text-zinc-200 font-medium">启用动态高频词实时监控</div>
                  <div className="text-[11px] text-zinc-500">按当前对话最近几轮统计，超标才注入精准提醒（支持角色白名单）</div>
                </div>
                <input
                  type="checkbox"
                  checked={cfg.antiSlop.enableDynamicMonitor}
                  onChange={(e) =>
                    setCfg({ ...cfg, antiSlop: { ...cfg.antiSlop, enableDynamicMonitor: e.target.checked } })
                  }
                  className="accent-emerald-500"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">统计最近 N 条回复</label>
                  <input
                    type="number"
                    min="2"
                    max="15"
                    value={cfg.antiSlop.dynamicWindowMessages}
                    onChange={(e) =>
                      setCfg({ ...cfg, antiSlop: { ...cfg.antiSlop, dynamicWindowMessages: Number(e.target.value) } })
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-200"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">触发提醒阈值 (次)</label>
                  <input
                    type="number"
                    min="2"
                    max="10"
                    value={cfg.antiSlop.repeatThreshold}
                    onChange={(e) =>
                      setCfg({ ...cfg, antiSlop: { ...cfg.antiSlop, repeatThreshold: Number(e.target.value) } })
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-200"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">监测词库（逗号隔开）</label>
                <input
                  value={(cfg.antiSlop.watchWords || []).join(', ')}
                  onChange={(e) =>
                    setCfg({
                      ...cfg,
                      antiSlop: {
                        ...cfg.antiSlop,
                        watchWords: e.target.value
                          .split(/[,，\s]+/)
                          .map((x) => x.trim())
                          .filter(Boolean),
                      },
                    })
                  }
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                />
              </div>
            </div>

            {/* 2. User Preference Profiler */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Heart className="w-3.5 h-3.5 text-rose-400" /> 玩家喜好分析档案
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={async () => {
                      setAnalyzingPrefs(true);
                      try {
                        const res = await api.analyzeUserPreferences(chatId);
                        setCfg({ ...cfg, userPreferences: res.userPreferences });
                        setNotice('已根据近期互动更新玩家偏好档案');
                      } catch (e: any) {
                        setNotice(`分析失败: ${e.message}`);
                      } finally {
                        setAnalyzingPrefs(false);
                      }
                    }}
                    disabled={analyzingPrefs}
                    className="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 text-[11px] disabled:opacity-40"
                  >
                    {analyzingPrefs ? '分析中...' : 'AI 分析喜好'}
                  </button>
                  <input
                    type="checkbox"
                    checked={cfg.userPreferences.enabled}
                    onChange={(e) =>
                      setCfg({ ...cfg, userPreferences: { ...cfg.userPreferences, enabled: e.target.checked } })
                    }
                    className="accent-rose-500"
                  />
                </div>
              </div>
              <textarea
                rows={3}
                value={cfg.userPreferences.profileText}
                onChange={(e) =>
                  setCfg({ ...cfg, userPreferences: { ...cfg.userPreferences, profileText: e.target.value } })
                }
                placeholder="可视化玩家偏好档案（可点击「AI 分析喜好」自动总结，也可随时手改或关闭）..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
              />
            </div>

            {/* 3. Live Web Search ("狐搜") */}
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Globe className="w-3.5 h-3.5 text-sky-400" /> 实时联网搜索
                </span>
                <label className="flex items-center gap-1 text-[11px] text-zinc-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cfg.webSearch.autoSearchBeforeReply}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        webSearch: { ...cfg.webSearch, autoSearchBeforeReply: e.target.checked },
                      })
                    }
                    className="accent-sky-500"
                  />
                  发前自动判断是否联网
                </label>
              </div>

              <div className="flex gap-1.5">
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={async (e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      setSearchingWeb(true);
                      try {
                        const res = await api.webSearch(searchQuery);
                        setSearchResults(res.results);
                      } catch (err: any) {
                        setNotice(`搜索失败: ${err.message}`);
                      } finally {
                        setSearchingWeb(false);
                      }
                    }
                  }}
                  placeholder="手动联网搜资料（如：扬州瘦西湖 / MyGO 角色设定）..."
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                />
                <button
                  onClick={async () => {
                    if (!searchQuery.trim()) return;
                    setSearchingWeb(true);
                    try {
                      const res = await api.webSearch(searchQuery);
                      setSearchResults(res.results);
                      if (res.results.length === 0) setNotice('未搜到结果，可换个关键词或配置 Tavily Key');
                    } catch (err: any) {
                      setNotice(`搜索失败: ${err.message}`);
                    } finally {
                      setSearchingWeb(false);
                    }
                  }}
                  disabled={searchingWeb}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40"
                >
                  <Search className="w-3.5 h-3.5" />
                </button>
              </div>

              {searchResults.length > 0 && (
                <div className="space-y-1.5 max-h-48 overflow-y-auto">
                  {searchResults.map((r, i) => (
                    <div key={i} className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sky-300 truncate">{r.title}</span>
                        <button
                          onClick={() =>
                            handleSaveState({
                              tempDirective: `${state.tempDirective ? state.tempDirective + '\n' : ''}[参考资料: ${r.title}] ${r.snippet}`,
                            })
                          }
                          className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 shrink-0"
                        >
                          注入本轮
                        </button>
                      </div>
                      <div className="text-[11px] text-zinc-400 leading-relaxed">{r.snippet}</div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-zinc-800/70">
                <select
                  value={cfg.webSearch.provider}
                  onChange={(e) =>
                    setCfg({ ...cfg, webSearch: { ...cfg.webSearch, provider: e.target.value as any } })
                  }
                  className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-200"
                >
                  <option value="duckduckgo">免费免Key (DDG/Wiki)</option>
                  <option value="tavily">Tavily 专业搜索</option>
                </select>
                {cfg.webSearch.provider === 'tavily' && (
                  <input
                    type="password"
                    value={cfg.webSearch.tavilyApiKey}
                    onChange={(e) =>
                      setCfg({ ...cfg, webSearch: { ...cfg.webSearch, tavilyApiKey: e.target.value } })
                    }
                    placeholder="Tavily API Key"
                    className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-200"
                  />
                )}
              </div>
            </div>

            <button
              onClick={handleSaveCfg}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            >
              <Save className="w-3.5 h-3.5" /> 保存卫士、偏好与联网配置
            </button>
          </>
        )}
      </div>
    </div>
  );
};
