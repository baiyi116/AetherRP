import React, { useEffect, useState } from 'react';
import {
  Brain,
  Sparkles,
  Trash2,
  Plus,
  X,
  Sliders,
  BookMarked,
  Users,
  RefreshCw,
  BookPlus,
} from 'lucide-react';
import type { MemoryEntity, MemoryEvent, Phase2Config } from '../types';
import { api } from '../api';

interface Props {
  chatId: string;
  refreshSignal: number;
  onClose: () => void;
}

const CAT_LABELS: Record<MemoryEntity['category'], { label: string; cls: string }> = {
  character: { label: '人物', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' },
  foreshadow: { label: '伏笔', cls: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  item: { label: '物品', cls: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  location: { label: '地点', cls: 'bg-violet-500/15 text-violet-300 border-violet-500/30' },
  other: { label: '其他', cls: 'bg-zinc-800 text-zinc-300 border-zinc-700' },
};

export const MemoryPanel: React.FC<Props> = ({ chatId, refreshSignal, onClose }) => {
  const [tab, setTab] = useState<'events' | 'entities' | 'settings'>('events');
  const [events, setEvents] = useState<MemoryEvent[]>([]);
  const [entities, setEntities] = useState<MemoryEntity[]>([]);
  const [extracting, setExtracting] = useState(false);
  const [cfg, setCfg] = useState<Phase2Config | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Manual add forms
  const [newSummary, setNewSummary] = useState('');
  const [newEntName, setNewEntName] = useState('');
  const [newEntCat, setNewEntCat] = useState<MemoryEntity['category']>('character');
  const [newEntNote, setNewEntNote] = useState('');
  const [editingFogEntityId, setEditingFogEntityId] = useState<string | null>(null);
  const [fogDraft, setFogDraft] = useState('');

  const loadMemory = async () => {
    try {
      const res = await api.getChatMemory(chatId);
      setEvents(res.events);
      setEntities(res.entities);
      setExtracting(res.extracting);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadMemory();
    api.getPhase2Config().then(setCfg).catch(() => {});
  }, [chatId, refreshSignal]);

  const handleExtractNow = async () => {
    setExtracting(true);
    setNotice('正在调用副手模型提炼本轮客观事件与实体补丁...');
    try {
      const res = await api.extractChatMemory(chatId);
      setEvents(res.memory.events);
      setEntities(res.memory.entities);
      setNotice(`提炼完成！${res.event ? '已记录 1 条新事件，' : ''}更新了 ${res.patchedCount} 个实体补丁`);
    } catch (e: any) {
      setNotice(`提炼失败: ${e.message}`);
    } finally {
      setExtracting(false);
    }
  };

  const handleSaveCfg = async () => {
    if (!cfg) return;
    const saved = await api.savePhase2Config(cfg);
    setCfg(saved);
    setNotice('双轨记忆引擎配置已保存');
  };

  return (
    <div className="w-full h-full bg-zinc-900/80 flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-emerald-400" />
          <span className="text-sm font-semibold text-zinc-100">双轨记忆库</span>
          {extracting && <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={handleExtractNow}
            disabled={extracting}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-[11px] text-emerald-300 disabled:opacity-40"
            title="调用副手模型提炼最新一轮对话"
          >
            <Sparkles className={`w-3 h-3 ${extracting ? 'animate-spin' : ''}`} />
            {extracting ? '提炼中' : '提炼本轮'}
          </button>
          <button onClick={loadMemory} className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800" title="刷新">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button onClick={onClose} className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 p-2 border-b border-zinc-800 text-xs">
        <button
          onClick={() => setTab('events')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'events' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <BookMarked className="w-3.5 h-3.5" /> 账本 ({events.length})
        </button>
        <button
          onClick={() => setTab('entities')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'entities' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Users className="w-3.5 h-3.5" /> 实体 ({entities.length})
        </button>
        <button
          onClick={() => setTab('settings')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'settings' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" /> 设置
        </button>
      </div>

      {notice && (
        <div className="mx-3 mt-2.5 text-[11px] px-2.5 py-2 rounded-lg bg-emerald-950/50 border border-emerald-500/30 text-emerald-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="shrink-0 text-emerald-300 hover:text-white">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {tab === 'events' && (
          <>
            <div className="flex gap-1.5">
              <input
                value={newSummary}
                onChange={(e) => setNewSummary(e.target.value)}
                placeholder="手动补充一条客观事件..."
                className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
              />
              <button
                onClick={async () => {
                  if (!newSummary.trim()) return;
                  await api.createMemoryEvent(chatId, { summary: newSummary.trim() });
                  setNewSummary('');
                  loadMemory();
                }}
                className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {events.length === 0 ? (
              <div className="text-xs text-zinc-500 text-center py-8 leading-relaxed">
                暂无客观事件记录。<br />
                点击上方「提炼本轮」，或在「设置」中开启回复后后台自动提炼。
              </div>
            ) : (
              events.map((ev, idx) => (
                <div key={ev.id} className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-emerald-300">
                      #{idx + 1} {[ev.timeLabel, ev.location].filter(Boolean).join(' · ') || '剧情事件'}
                    </span>
                    <button
                      onClick={async () => {
                        await api.deleteMemoryEvent(chatId, ev.id);
                        loadMemory();
                      }}
                      className="text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <p className="text-zinc-200 leading-relaxed">{ev.summary}</p>
                  {ev.participants.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {ev.participants.map((p) => (
                        <span key={p} className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                          {p}
                        </span>
                      ))}
                    </div>
                  )}
                  {ev.foreshadowing && (
                    <div className="text-[11px] text-amber-300/90 bg-amber-950/30 border border-amber-500/20 rounded-md px-2 py-1">
                      伏笔：{ev.foreshadowing}
                    </div>
                  )}
                </div>
              ))
            )}
          </>
        )}

        {tab === 'entities' && (
          <>
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-2.5 space-y-2 text-xs">
              <div className="flex gap-1.5">
                <select
                  value={newEntCat}
                  onChange={(e) => setNewEntCat(e.target.value as any)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-zinc-200"
                >
                  <option value="character">人物</option>
                  <option value="foreshadow">伏笔</option>
                  <option value="item">物品</option>
                  <option value="location">地点</option>
                  <option value="other">其他</option>
                </select>
                <input
                  value={newEntName}
                  onChange={(e) => setNewEntName(e.target.value)}
                  placeholder="实体名称"
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200"
                />
              </div>
              <div className="flex gap-1.5">
                <input
                  value={newEntNote}
                  onChange={(e) => setNewEntNote(e.target.value)}
                  placeholder="当前状态/态度/关键属性..."
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200"
                />
                <button
                  onClick={async () => {
                    if (!newEntName.trim()) return;
                    await api.createMemoryEntity(chatId, {
                      category: newEntCat,
                      name: newEntName.trim(),
                      attributes: newEntNote.trim() ? { 说明: newEntNote.trim() } : {},
                    });
                    setNewEntName('');
                    setNewEntNote('');
                    loadMemory();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-xs"
                >
                  添加
                </button>
              </div>
            </div>

            {entities.length === 0 ? (
              <div className="text-xs text-zinc-500 text-center py-8">
                暂无活体实体记录。提炼本轮后将自动按增量补丁维护人物关系、物品与伏笔。
              </div>
            ) : (
              entities.map((ent) => {
                const badge = CAT_LABELS[ent.category] || CAT_LABELS.other;
                return (
                  <div key={ent.id} className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span className={`text-[10px] px-1.5 py-0.5 rounded border ${badge.cls}`}>{badge.label}</span>
                        <span className="font-semibold text-zinc-100">{ent.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => {
                            if (editingFogEntityId === ent.id) {
                              setEditingFogEntityId(null);
                            } else {
                              setEditingFogEntityId(ent.id);
                              setFogDraft((ent.knownBy || []).join(', '));
                            }
                          }}
                          className="px-1.5 py-0.5 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-[10px] text-amber-300"
                          title="信息隔离 / 防全知：限制哪些角色知晓此实体或秘密"
                        >
                          {ent.knownBy && ent.knownBy.length > 0 ? `仅知情者: ${ent.knownBy.join('、')}` : '知情范围'}
                        </button>
                        <button
                          onClick={async () => {
                            try {
                              const res = await api.promoteEntityToLorebook(chatId, ent.id);
                              setNotice(`已将「${res.entityName}」沉淀至本对话专属世界书《${res.lorebookName}》`);
                            } catch (e: any) {
                              setNotice(`沉淀失败: ${e.message}`);
                            }
                          }}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-violet-500/15 hover:bg-violet-500/25 border border-violet-500/30 text-[10px] text-violet-300"
                          title="新建或追加到当前对话专属世界书（不污染其他对话）"
                        >
                          <BookPlus className="w-3 h-3" /> 沉淀世界书
                        </button>
                        <button
                          onClick={async () => {
                            await api.deleteMemoryEntity(chatId, ent.id);
                            loadMemory();
                          }}
                          className="text-zinc-500 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    {editingFogEntityId === ent.id && (
                      <div className="flex items-center gap-1.5 pt-1">
                        <input
                          autoFocus
                          value={fogDraft}
                          onChange={(e) => setFogDraft(e.target.value)}
                          onKeyDown={async (e) => {
                            if (e.key === 'Enter') {
                              const list = fogDraft.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
                              await api.updateMemoryEntity(chatId, ent.id, { knownBy: list });
                              setEditingFogEntityId(null);
                              loadMemory();
                            } else if (e.key === 'Escape') {
                              setEditingFogEntityId(null);
                            }
                          }}
                          placeholder="输入知情角色名（逗号分隔，留空表示公开）"
                          className="flex-1 bg-zinc-900 border border-amber-500/50 rounded-lg px-2 py-1 text-[11px] text-zinc-100 focus:outline-none"
                        />
                        <button
                          onClick={async () => {
                            const list = fogDraft.split(/[,，、]/).map((s) => s.trim()).filter(Boolean);
                            await api.updateMemoryEntity(chatId, ent.id, { knownBy: list });
                            setEditingFogEntityId(null);
                            loadMemory();
                          }}
                          className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[10px]"
                        >
                          确定
                        </button>
                        <button
                          onClick={() => setEditingFogEntityId(null)}
                          className="px-1.5 py-1 rounded-lg bg-zinc-800 text-zinc-400 text-[10px]"
                        >
                          取消
                        </button>
                      </div>
                    )}
                    <div className="space-y-1">
                      {Object.entries(ent.attributes || {}).map(([k, v]) => (
                        <div key={k} className="text-[11px] text-zinc-300">
                          <span className="text-zinc-500">{k}：</span>
                          {v}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}

        {tab === 'settings' && cfg && (
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 cursor-pointer">
              <div>
                <div className="font-medium text-zinc-200">启用双轨记忆注入</div>
                <div className="text-[11px] text-zinc-500">发送前注入事件账本与相关实体，并启用滑动原文窗口</div>
              </div>
              <input
                type="checkbox"
                checked={cfg.memory.enabled}
                onChange={(e) => setCfg({ ...cfg, memory: { ...cfg.memory, enabled: e.target.checked } })}
                className="accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 cursor-pointer">
              <div>
                <div className="font-medium text-zinc-200">回复后后台自动提炼（异步）</div>
                <div className="text-[11px] text-zinc-500">主模型输出完后，副手模型后台悄悄更新账本与实体</div>
              </div>
              <input
                type="checkbox"
                checked={cfg.memory.autoExtractAfterReply}
                onChange={(e) =>
                  setCfg({ ...cfg, memory: { ...cfg.memory, autoExtractAfterReply: e.target.checked } })
                }
                className="accent-emerald-500"
              />
            </label>

            <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-2.5">
              <div>
                <label className="text-zinc-400 block mb-1">
                  滑动原文窗口（保留最近 N 条消息原文，0 = 不截断）
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={cfg.memory.slidingWindowMessages}
                  onChange={(e) =>
                    setCfg({ ...cfg, memory: { ...cfg.memory, slidingWindowMessages: Number(e.target.value) } })
                  }
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-zinc-400 block mb-1">最多注入事件条数</label>
                  <input
                    type="number"
                    min="5"
                    max="60"
                    value={cfg.memory.maxInjectedEvents}
                    onChange={(e) =>
                      setCfg({ ...cfg, memory: { ...cfg.memory, maxInjectedEvents: Number(e.target.value) } })
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                  />
                </div>
                <div>
                  <label className="text-zinc-400 block mb-1">最多注入实体个数</label>
                  <input
                    type="number"
                    min="3"
                    max="30"
                    value={cfg.memory.maxInjectedEntities}
                    onChange={(e) =>
                      setCfg({ ...cfg, memory: { ...cfg.memory, maxInjectedEntities: Number(e.target.value) } })
                    }
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                  />
                </div>
              </div>
            </div>

            <button
              onClick={handleSaveCfg}
              className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
            >
              保存记忆引擎设置
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
