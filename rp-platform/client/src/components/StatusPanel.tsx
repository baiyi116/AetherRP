import React, { useEffect, useState } from 'react';
import {
  Activity,
  Sparkles,
  RefreshCw,
  X,
  Plus,
  Trash2,
  Sliders,
  LayoutGrid,
  FileCode2,
  Upload,
  Download,
  Save,
} from 'lucide-react';
import type { CharacterCard, Lorebook, Phase2Config, Preset, StatusSnapshot, StatusTemplate } from '../types';
import { api } from '../api';
import { SandboxedHtmlFrame } from './SandboxedHtmlFrame';

interface Props {
  chatId: string;
  lorebooks: Lorebook[];
  characters?: CharacterCard[];
  presets?: Preset[];
  isMobileLayout?: boolean;
  refreshSignal: number;
  onConfigChanged?: (cfg: Phase2Config) => void;
  onClose: () => void;
}

const StructuredValue: React.FC<{ value: any }> = ({ value }) => {
  if (value === null || value === undefined || value === '') {
    return <span className="text-zinc-500">-</span>;
  }
  if (Array.isArray(value)) {
    return (
      <div className="space-y-1.5 mt-1">
        {value.map((item, idx) => (
          <div key={idx} className="bg-zinc-900/80 border border-zinc-800 rounded-lg p-2">
            <StructuredValue value={item} />
          </div>
        ))}
      </div>
    );
  }
  if (typeof value === 'object') {
    return (
      <div className="space-y-1">
        {Object.entries(value).map(([k, v]) => (
          <div key={k} className="text-xs">
            <span className="text-zinc-400">{k}：</span>
            {typeof v === 'object' && v !== null ? (
              <div className="pl-2 mt-0.5">
                <StructuredValue value={v} />
              </div>
            ) : (
              <span className="text-zinc-100">{String(v)}</span>
            )}
          </div>
        ))}
      </div>
    );
  }
  return <span className="text-zinc-100">{String(value)}</span>;
};

export const StatusPanel: React.FC<Props> = ({
  chatId,
  lorebooks,
  characters = [],
  presets = [],
  isMobileLayout = false,
  refreshSignal,
  onConfigChanged,
  onClose,
}) => {
  const [tab, setTab] = useState<'live' | 'templates' | 'settings'>('live');
  const [statuses, setStatuses] = useState<StatusSnapshot[]>([]);
  const [statData, setStatData] = useState<Record<string, any>>({});
  const [activeStatusIdx, setActiveStatusIdx] = useState(0);
  const [templates, setTemplates] = useState<StatusTemplate[]>([]);
  const [editingTpl, setEditingTpl] = useState<StatusTemplate | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [cfg, setCfg] = useState<Phase2Config | null>(null);
  const [detectedTags, setDetectedTags] = useState<string[]>([]);
  const [customTagInput, setCustomTagInput] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [editingMvu, setEditingMvu] = useState(false);
  const [mvuJsonDraft, setMvuJsonDraft] = useState('');
  const [savingMvu, setSavingMvu] = useState(false);

  const loadAll = async () => {
    try {
      const [stRes, tplRes, p2] = await Promise.all([
        api.getChatStatuses(chatId),
        api.listStatusTemplates(),
        api.getPhase2Config(),
      ]);
      setStatuses(stRes.statuses);
      setStatData(stRes.statData || {});
      setAnalyzing(stRes.analyzing);
      setDetectedTags(stRes.detectedTags || []);
      setTemplates(tplRes.templates);
      setCfg(p2);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, [chatId, refreshSignal]);

  const handleAnalyzeNow = async (templateId?: string) => {
    setAnalyzing(true);
    setNotice('正在调用副手模型独立分析最新剧情状态...');
    try {
      const res = await api.analyzeChatStatuses(chatId, templateId);
      setStatuses(res.statuses);
      setNotice(`分析完成！已更新 ${res.updatedCount} 个独立状态面板`);
    } catch (e: any) {
      setNotice(`分析失败: ${e.message}`);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImportTemplate = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const created = await api.createStatusTemplate(raw);
      setTemplates((prev) => [...prev, created]);
      setEditingTpl(created);
      setNotice(`已导入自定义状态模板「${created.name}」`);
    } catch (e: any) {
      setNotice(`导入模板失败: ${e.message}`);
    }
  };

  const handleExportTemplate = (tpl: StatusTemplate) => {
    const blob = new Blob([JSON.stringify(tpl, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `status-template-${tpl.name}.json`;
    a.click();
  };

  const handleSaveCfg = async (override?: Phase2Config) => {
    const target = override || cfg;
    if (!target) return;
    const saved = await api.savePhase2Config(target);
    setCfg(saved);
    onConfigChanged?.(saved);
    const rescanned = await api.rescanChatStatuses(chatId);
    setStatuses(rescanned.statuses);
    setDetectedTags(rescanned.detectedTags || []);
    setNotice('状态中心设置已保存并已重新扫描当前对话状态栏');
  };

  const addCustomTags = async (raw: string) => {
    if (!cfg) return;
    const incoming = raw
      .split(/[,，;\s]+/)
      .map((x) => x.replace(/[<>\/\s]/g, '').trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    const nextTags = Array.from(new Set([...(cfg.status.customExtractTags || []), ...incoming]));
    setCustomTagInput('');
    await handleSaveCfg({ ...cfg, status: { ...cfg.status, customExtractTags: nextTags } });
  };

  const removeCustomTag = async (tag: string) => {
    if (!cfg) return;
    const nextTags = (cfg.status.customExtractTags || []).filter((t) => t !== tag);
    await handleSaveCfg({ ...cfg, status: { ...cfg.status, customExtractTags: nextTags } });
  };

  const activeSnap = statuses[activeStatusIdx] || statuses[0] || null;

  return (
    <div className="w-full h-full bg-zinc-900/80 flex flex-col">
      {/* Header */}
      <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-sky-400" />
          <span className="text-sm font-semibold text-zinc-100">独立状态中心</span>
          {analyzing && <span className="w-2 h-2 rounded-full bg-sky-400 animate-pulse" />}
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => handleAnalyzeNow()}
            disabled={analyzing}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/30 border border-sky-500/40 text-[11px] text-sky-300 disabled:opacity-40"
            title="调用副手模型分析最新剧情并刷新状态"
          >
            <Sparkles className={`w-3 h-3 ${analyzing ? 'animate-spin' : ''}`} />
            {analyzing ? '推演中' : '立即推演'}
          </button>
          <button onClick={loadAll} className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800" title="刷新">
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
          <button onClick={onClose} className="p-1 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Tabs */}
      <div className="grid grid-cols-3 gap-1 p-2 border-b border-zinc-800 text-xs">
        <button
          onClick={() => setTab('live')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'live' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" /> 状态 ({statuses.length})
        </button>
        <button
          onClick={() => setTab('templates')}
          className={`flex items-center justify-center gap-1 py-1.5 rounded-lg ${
            tab === 'templates' ? 'bg-zinc-800 text-zinc-100 font-medium' : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <FileCode2 className="w-3.5 h-3.5" /> 模板 ({templates.length})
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
        <div className="mx-3 mt-2.5 text-[11px] px-2.5 py-2 rounded-lg bg-sky-950/50 border border-sky-500/30 text-sky-200 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="shrink-0 text-sky-300 hover:text-white">
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {tab === 'live' && (
          <>
            {statuses.length === 0 ? (
              <div className="text-xs text-zinc-500 text-center py-10 leading-relaxed">
                当前对话暂无状态数据。<br />
                • 若角色卡/预设自带状态栏标签，系统会自动剥离到这里；<br />
                • 或点击上方「立即推演」由副手模型按模板独立分析！
              </div>
            ) : (
              <>
                {/* Sub-tabs per status panel */}
                <div className="flex flex-wrap gap-1.5">
                  {statuses.map((s, idx) => (
                    <button
                      key={s.id}
                      onClick={() => setActiveStatusIdx(idx)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${
                        activeSnap?.id === s.id
                          ? 'bg-sky-600/20 border-sky-500/50 text-sky-200 font-medium'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {s.tabName}
                    </button>
                  ))}
                </div>

                {activeSnap && (
                  <div className="space-y-2.5">
                    {activeSnap.rawHtml ? (
                      <SandboxedHtmlFrame
                        key={activeSnap.id}
                        chatId={chatId}
                        html={activeSnap.rawHtml}
                        data={activeSnap.structuredData}
                        statData={statData}
                        mobilePannable={isMobileLayout}
                        defaultHeight={420}
                        title={activeSnap.tabName}
                      />
                    ) : activeSnap.structuredData ? (
                      <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3.5 space-y-2">
                        <StructuredValue value={activeSnap.structuredData} />
                      </div>
                    ) : null}
                  </div>
                )}

                <details className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 text-xs">
                  <summary className="cursor-pointer font-medium text-indigo-300 select-none flex items-center justify-between">
                    <span>原生 MVU 实时变量树 ({Object.keys(statData || {}).length} 项)</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        if (!editingMvu) {
                          setMvuJsonDraft(JSON.stringify(statData || {}, null, 2));
                          setEditingMvu(true);
                        } else {
                          setEditingMvu(false);
                        }
                      }}
                      className="px-2 py-0.5 rounded bg-indigo-600/25 hover:bg-indigo-600/40 text-[11px] text-indigo-200"
                    >
                      {editingMvu ? '取消编辑' : '手动编辑变量'}
                    </button>
                  </summary>
                  <div className="mt-2 pt-2 border-t border-zinc-800/80">
                    {editingMvu ? (
                      <div className="space-y-2">
                        <textarea
                          value={mvuJsonDraft}
                          onChange={(e) => setMvuJsonDraft(e.target.value)}
                          rows={12}
                          className="w-full p-2.5 rounded-lg bg-zinc-900 border border-zinc-700 text-[11px] font-mono text-zinc-100 focus:outline-none focus:border-indigo-500"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingMvu(false)}
                            className="px-2.5 py-1 rounded-lg bg-zinc-800 text-zinc-300 text-[11px]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={savingMvu}
                            onClick={async () => {
                              try {
                                const parsed = JSON.parse(mvuJsonDraft);
                                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                                  setNotice('变量根节点必须是 JSON 对象 {}');
                                  return;
                                }
                                setSavingMvu(true);
                                const res = await api.saveChatVariables(chatId, parsed);
                                setStatData(res.statData || parsed);
                                setEditingMvu(false);
                                setNotice('MVU 变量已手动保存并实时同步至状态栏');
                              } catch (err: any) {
                                setNotice(`JSON 格式错误: ${err?.message || '请检查括号和逗号'}`);
                              } finally {
                                setSavingMvu(false);
                              }
                            }}
                            className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                          >
                            {savingMvu ? '保存中...' : '保存并同步状态栏'}
                          </button>
                        </div>
                      </div>
                    ) : Object.keys(statData || {}).length > 0 ? (
                      <StructuredValue value={statData} />
                    ) : (
                      <div className="text-zinc-500 py-2">当前对话暂无 MVU 变量，可点击上方「手动编辑变量」新增初始 JSON。</div>
                    )}
                  </div>
                </details>
              </>
            )}
          </>
        )}

        {tab === 'templates' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <button
                onClick={async () => {
                  const created = await api.createStatusTemplate({
                    name: '新自定义状态栏',
                    mode: 'independent_llm',
                    analysisPrompt: '分析最新剧情并输出 JSON：{"当前状态":""}',
                  });
                  setTemplates((prev) => [...prev, created]);
                  setEditingTpl(created);
                }}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> 新建模板
              </button>
              <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs cursor-pointer">
                <Upload className="w-3.5 h-3.5" /> 导入模板 JSON
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => handleImportTemplate(e.target.files?.[0])}
                />
              </label>
            </div>

            {templates.map((tpl) => {
              const isEditing = editingTpl?.id === tpl.id;
              return (
                <div key={tpl.id} className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <input
                        type="checkbox"
                        checked={tpl.enabled}
                        disabled={tpl.scope === 'orphaned'}
                        title={tpl.scope === 'orphaned' ? '遗留资源不生效，请先编辑切换作用域后再启用' : '启用/停用模板'}
                        onChange={async (e) => {
                          const updated = await api.updateStatusTemplate(tpl.id, { enabled: e.target.checked });
                          setTemplates((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                        }}
                        className="accent-sky-500 disabled:opacity-40"
                      />
                      <span className="font-semibold text-zinc-100 truncate">{tpl.name}</span>
                      {tpl.scope === 'orphaned' && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/70 text-amber-300 border border-amber-700/50 shrink-0">
                          遗留资源
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => setEditingTpl(isEditing ? null : tpl)}
                        className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px]"
                      >
                        {isEditing ? '收起' : '编辑'}
                      </button>
                      <button
                        onClick={() => handleExportTemplate(tpl)}
                        className="p-1 text-zinc-400 hover:text-zinc-100"
                        title="导出模板 JSON"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={async () => {
                          await api.deleteStatusTemplate(tpl.id);
                          setTemplates((prev) => prev.filter((x) => x.id !== tpl.id));
                          if (isEditing) setEditingTpl(null);
                        }}
                        className="p-1 text-zinc-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {tpl.scope === 'orphaned' && (
                    <div className="px-2.5 py-1.5 rounded-lg bg-amber-950/35 border border-amber-700/50 text-[11px] text-amber-200/95">
                      {tpl.legacyInfo ? (
                        <>
                          原来源：
                          {tpl.legacyInfo.sourceType === 'character'
                            ? '角色卡'
                            : tpl.legacyInfo.sourceType === 'preset'
                              ? '预设'
                              : '世界书'}
                          「{tpl.legacyInfo.sourceName}」 · 删除于{' '}
                          {new Date(tpl.legacyInfo.deletedAt).toLocaleString('zh-CN', { hour12: false })}
                        </>
                      ) : (
                        '遗留资源（原绑定来源已删除）'
                      )}
                      ；当前不生效，请点「编辑」切换作用域后再手动启用。
                    </div>
                  )}

                  {isEditing && editingTpl && (
                    <div className="pt-2 border-t border-zinc-800 space-y-2">
                      <input
                        value={editingTpl.name}
                        onChange={(e) => setEditingTpl({ ...editingTpl, name: e.target.value })}
                        placeholder="模板名称"
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100"
                      />
                      <select
                        value={editingTpl.mode}
                        onChange={(e) => setEditingTpl({ ...editingTpl, mode: e.target.value as any })}
                        className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                      >
                        <option value="independent_llm">独立副手模型推演（主模型无需写状态代码）</option>
                        <option value="extract_from_chat">仅从正文自动识别并剥离标签块</option>
                      </select>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] text-zinc-400 block mb-1">生效作用域</label>
                          <select
                            value={editingTpl.scope || 'global'}
                            onChange={(e) => {
                              const nextScope = e.target.value as 'global' | 'character' | 'preset' | 'orphaned';
                              setEditingTpl({
                                ...editingTpl,
                                scope: nextScope,
                                targetId: nextScope === 'global' || nextScope === 'orphaned' ? null : editingTpl.targetId || null,
                                enabled: nextScope === 'orphaned' ? false : editingTpl.enabled,
                              });
                            }}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                          >
                            <option value="global">全局生效</option>
                            <option value="character">仅绑定指定角色卡</option>
                            <option value="preset">仅绑定指定预设</option>
                            <option value="orphaned">遗留资源（不生效，待重新绑定）</option>
                          </select>
                        </div>
                        {editingTpl.scope === 'character' && (
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">绑定角色卡</label>
                            <select
                              value={editingTpl.targetId || ''}
                              onChange={(e) => setEditingTpl({ ...editingTpl, targetId: e.target.value || null })}
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                            >
                              <option value="">-- 选择角色卡 --</option>
                              {characters.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                        {editingTpl.scope === 'preset' && (
                          <div>
                            <label className="text-[11px] text-zinc-400 block mb-1">绑定预设</label>
                            <select
                              value={editingTpl.targetId || ''}
                              onChange={(e) => setEditingTpl({ ...editingTpl, targetId: e.target.value || null })}
                              className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                            >
                              <option value="">-- 选择预设 --</option>
                              {presets.map((p) => (
                                <option key={p.id} value={p.id}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">
                          绑定参考世界书（可选，如绑定身体追踪规则书让副手模型照规则核算）
                        </label>
                        <select
                          value={editingTpl.linkedLorebookId || ''}
                          onChange={(e) =>
                            setEditingTpl({ ...editingTpl, linkedLorebookId: e.target.value || null })
                          }
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                        >
                          <option value="">不绑定特定世界书</option>
                          {lorebooks.map((lb) => (
                            <option key={lb.id} value={lb.id}>
                              {lb.name} ({lb.entries.length} 条)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">自定义识别标签名（逗号隔开，如 body_record, status）</label>
                        <input
                          value={(editingTpl.tagPatterns || []).join(', ')}
                          onChange={(e) =>
                            setEditingTpl({
                              ...editingTpl,
                              tagPatterns: e.target.value
                                .split(',')
                                .map((x) => x.trim())
                                .filter(Boolean),
                            })
                          }
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">副手独立分析指令 / JSON 格式要求</label>
                        <textarea
                          rows={3}
                          value={editingTpl.analysisPrompt}
                          onChange={(e) => setEditingTpl({ ...editingTpl, analysisPrompt: e.target.value })}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-zinc-200"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">
                          自定义沙盒 HTML/CSS 渲染模板（可选，留空则自动画结构化卡片；可用 window.AETHER_STATUS_DATA 读取 JSON）
                        </label>
                        <textarea
                          rows={3}
                          value={editingTpl.renderHtml}
                          onChange={(e) => setEditingTpl({ ...editingTpl, renderHtml: e.target.value })}
                          placeholder="留空即使用原生结构化卡片渲染..."
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 font-mono text-[11px] text-zinc-200"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          onClick={async () => {
                            const updated = await api.updateStatusTemplate(editingTpl.id, editingTpl);
                            setTemplates((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                            setEditingTpl(null);
                            setNotice(`已保存模板「${updated.name}」`);
                          }}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs"
                        >
                          <Save className="w-3.5 h-3.5" /> 保存模板
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'settings' && cfg && (
          <div className="space-y-3 text-xs">
            <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 cursor-pointer">
              <div>
                <div className="font-medium text-zinc-200">启用独立状态中心</div>
                <div className="text-[11px] text-zinc-500">自动识别对话状态块并启用历史旧状态裁剪</div>
              </div>
              <input
                type="checkbox"
                checked={cfg.status.enabled}
                onChange={(e) => setCfg({ ...cfg, status: { ...cfg.status, enabled: e.target.checked } })}
                className="accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 cursor-pointer">
              <div>
                <div className="font-medium text-zinc-200">从正文视觉区剥离状态块</div>
                <div className="text-[11px] text-zinc-500">让正文只保留纯粹剧情，状态栏统一放进本面板展示</div>
              </div>
              <input
                type="checkbox"
                checked={cfg.status.stripFromMainChat}
                onChange={(e) => setCfg({ ...cfg, status: { ...cfg.status, stripFromMainChat: e.target.checked } })}
                className="accent-sky-500"
              />
            </label>

            <label className="flex items-center justify-between bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 cursor-pointer">
              <div>
                <div className="font-medium text-zinc-200">回复后后台自动独立推演（异步）</div>
                <div className="text-[11px] text-zinc-500">主回复完成后，副手模型后台按已启用的模板自动更新状态</div>
              </div>
              <input
                type="checkbox"
                checked={cfg.status.autoAnalyzeAfterReply}
                onChange={(e) =>
                  setCfg({ ...cfg, status: { ...cfg.status, autoAnalyzeAfterReply: e.target.checked } })
                }
                className="accent-sky-500"
              />
            </label>

            <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3">
              <label className="text-zinc-400 block mb-1">
                发给主模型前保留最近 N 楼历史状态块（更早楼层的状态块自动裁剪省 Token）
              </label>
              <input
                type="number"
                min="0"
                max="10"
                value={cfg.status.keepRecentInPrompt}
                onChange={(e) =>
                  setCfg({ ...cfg, status: { ...cfg.status, keepRecentInPrompt: Number(e.target.value) } })
                }
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
              />
            </div>

            <div className="bg-zinc-950/70 border border-zinc-800 rounded-xl p-3 space-y-2">
              <div className="font-medium text-zinc-200">自定义状态栏提取标签</div>
              <div className="text-[11px] text-zinc-500">
                已内置自动提取 status / SFW / NSFW / UpdateVariable / body_record 及任意纯 JSON 标签；如作者用了其他冷门标签可在此添加：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(cfg.status.customExtractTags || []).map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-500/20 border border-sky-500/40 text-sky-200 font-mono text-[11px]"
                  >
                    &lt;{t}&gt;
                    <button onClick={() => removeCustomTag(t)} className="hover:text-white">
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-1.5">
                <input
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomTags(customTagInput);
                    }
                  }}
                  placeholder="输入标签名（逗号或空格隔开，如 my_hud, card）"
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-200"
                />
                <button
                  onClick={() => addCustomTags(customTagInput)}
                  disabled={!customTagInput.trim()}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white"
                >
                  添加
                </button>
              </div>
              {detectedTags.length > 0 && (
                <div className="pt-1 border-t border-zinc-800/70">
                  <div className="text-[11px] text-zinc-400 mb-1">本对话最新回复中检测到的自定义标签（点击添加）：</div>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedTags.map((t) => (
                      <button
                        key={t}
                        onClick={() => addCustomTags(t)}
                        className="text-[11px] px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 font-mono"
                      >
                        +&lt;{t}&gt;
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              onClick={() => handleSaveCfg()}
              className="w-full py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-medium"
            >
              保存状态中心设置
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
