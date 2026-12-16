import React, { useState } from 'react';
import {
  Plus,
  Save,
  Trash2,
  Upload,
  Cpu,
  User,
  Code2,
  RefreshCw,
  Zap,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  Copy,
  Wand2,
  Sparkles,
  Download,
  HardDrive,
} from 'lucide-react';
import type { CharacterCard, Lorebook, ModelEndpoint, ModelRouterConfig, Persona, Preset, RegexRule } from '../types';
import { api } from '../api';
import { LorebookBinder } from './LorebookBinder';
import { PromptStudioTab } from './PromptStudioTab';

interface Props {
  routerConfig: ModelRouterConfig;
  personas: Persona[];
  lorebooks: Lorebook[];
  presets: Preset[];
  characters: CharacterCard[];
  regexRules: RegexRule[];
  onRouterSaved: (cfg: ModelRouterConfig) => void;
  onRefreshAll: () => void;
}

const API_PRESET_URLS: Array<{
  label: string;
  provider: 'gemini' | 'openai_compatible';
  baseUrl: string;
  defaultModel: string;
}> = [
  {
    label: 'Gemini 官方直连',
    provider: 'gemini',
    baseUrl: 'https://generativelanguage.googleapis.com',
    defaultModel: 'gemini-2.5-pro',
  },
  {
    label: 'OpenAI 官方',
    provider: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4.1',
  },
  {
    label: 'DeepSeek 官方',
    provider: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
  },
  {
    label: 'OpenRouter',
    provider: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-pro-preview',
  },
  {
    label: '本地 Ollama',
    provider: 'openai_compatible',
    baseUrl: 'http://localhost:11434/v1',
    defaultModel: 'qwen2.5:14b',
  },
];

export const SettingsPanel: React.FC<Props> = ({
  routerConfig,
  personas,
  lorebooks,
  presets,
  characters,
  regexRules,
  onRouterSaved,
  onRefreshAll,
}) => {
  const [tab, setTab] = useState<'models' | 'prompts' | 'personas' | 'regex'>('models');
  const [cfg, setCfg] = useState<ModelRouterConfig>(routerConfig);
  const [notice, setNotice] = useState<string | null>(null);
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [fetchedModelsMap, setFetchedModelsMap] = useState<Record<string, string[]>>({});
  const [loadingModelsId, setLoadingModelsId] = useState<string | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResultMap, setTestResultMap] = useState<Record<string, { ok: boolean; text: string }>>({});
  const [expandedExtraMap, setExpandedExtraMap] = useState<Record<string, boolean>>({});
  const [expandedEndpointMap, setExpandedEndpointMap] = useState<Record<string, boolean>>({});
  const [editingRegexId, setEditingRegexId] = useState<string | null>(null);
  const [regexDraft, setRegexDraft] = useState<Partial<RegexRule>>({});

  const duplicateEndpoint = (ep: ModelEndpoint) => {
    const copy: ModelEndpoint = {
      ...ep,
      id: `ep_${Date.now()}`,
      name: `${ep.name} (副本)`,
    };
    setCfg({ ...cfg, endpoints: [...cfg.endpoints, copy] });
    setExpandedEndpointMap((prev) => ({ ...prev, [copy.id]: true }));
  };

  const addEndpoint = () => {
    const newEp: ModelEndpoint = {
      id: `ep_${Date.now()}`,
      name: '新模型接口（反代 / OpenAI 兼容）',
      provider: 'openai_compatible',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: '',
      model: 'gemini-2.5-pro',
      temperature: 1.0,
      topP: 0.95,
      topK: 0,
      frequencyPenalty: 0,
      presencePenalty: 0,
      maxTokens: 4096,
      contextLimit: 128000,
      extraHeaders: '',
      extraBody: '',
    };
    setCfg({ ...cfg, endpoints: [...cfg.endpoints, newEp] });
    setExpandedEndpointMap((prev) => ({ ...prev, [newEp.id]: true }));
  };

  const updateEndpoint = (id: string, patch: Partial<ModelEndpoint>) => {
    setCfg({
      ...cfg,
      endpoints: cfg.endpoints.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  };

  const removeEndpoint = (id: string) => {
    setCfg({
      ...cfg,
      endpoints: cfg.endpoints.filter((e) => e.id !== id),
    });
  };

  const saveRouter = async () => {
    const saved = await api.saveModelRouter(cfg);
    onRouterSaved(saved);
    setNotice('模型路由配置已保存');
  };

  const handleFetchModels = async (ep: ModelEndpoint) => {
    setLoadingModelsId(ep.id);
    setTestResultMap((prev) => ({ ...prev, [ep.id]: { ok: true, text: '正在获取模型列表...' } }));
    try {
      const res = await api.fetchModels({
        provider: ep.provider,
        baseUrl: ep.baseUrl,
        apiKey: ep.apiKey,
        extraHeaders: ep.extraHeaders,
      });
      setFetchedModelsMap((prev) => ({ ...prev, [ep.id]: res.models }));
      setTestResultMap((prev) => ({
        ...prev,
        [ep.id]: { ok: true, text: `成功获取到 ${res.models.length} 个可用模型，可在下拉框中选择` },
      }));
    } catch (e: any) {
      setTestResultMap((prev) => ({ ...prev, [ep.id]: { ok: false, text: e.message || '获取失败' } }));
    } finally {
      setLoadingModelsId(null);
    }
  };

  const handleTestEndpoint = async (ep: ModelEndpoint) => {
    setTestingId(ep.id);
    setTestResultMap((prev) => ({ ...prev, [ep.id]: { ok: true, text: '正在发送测试请求...' } }));
    try {
      const res = await api.testEndpoint(ep);
      setTestResultMap((prev) => ({
        ...prev,
        [ep.id]: { ok: true, text: `连接成功 (${res.latencyMs}ms) · 模型回复: ${res.reply}` },
      }));
    } catch (e: any) {
      setTestResultMap((prev) => ({ ...prev, [ep.id]: { ok: false, text: e.message || '测试失败' } }));
    } finally {
      setTestingId(null);
    }
  };

  const taskItems: Array<{ key: keyof ModelRouterConfig['taskOverrides']; label: string }> = [
    { key: 'lorebookCurator', label: '世界书 Layer 4 AI 策展审校' },
    { key: 'lorebookCatalog', label: '世界书目录简介生成' },
    { key: 'memoryLedger', label: '双轨记忆事件与实体提炼' },
    { key: 'statusAnalysis', label: '独立状态栏推演分析' },
    { key: 'outline', label: '双层活体大纲生成 / 六维滚动' },
    { key: 'preTurnJudge', label: '独立前置导演裁判' },
    { key: 'assistInput', label: 'AI 帮答 / 玩家代输入' },
    { key: 'worldClock', label: '世界时钟与场景校验' },
  ];

  return (
    <div className="h-full overflow-y-auto bg-zinc-950 p-6">
      <div className="max-w-4xl mx-auto space-y-5">
        <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
          <button
            onClick={() => setTab('models')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
              tab === 'models' ? 'bg-indigo-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Cpu className="w-4 h-4" /> 模型路由与 API
          </button>
          <button
            onClick={() => setTab('personas')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
              tab === 'personas' ? 'bg-indigo-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <User className="w-4 h-4" /> 用户人设 ({personas.length})
          </button>
          <button
            onClick={() => setTab('regex')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
              tab === 'regex' ? 'bg-indigo-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Code2 className="w-4 h-4" /> 兼容正则 ({regexRules.length})
          </button>
          <button
            onClick={() => setTab('prompts')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium ${
              tab === 'prompts' ? 'bg-indigo-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Sparkles className="w-4 h-4 text-amber-300" /> AI 提示词工坊
          </button>
        </div>

        {notice && (
          <div className="text-xs px-3.5 py-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-emerald-200">
            {notice}
          </div>
        )}

        {tab === 'prompts' && <PromptStudioTab />}

        {tab === 'models' && (
          <div className="space-y-5">
            {/* Global Main + Assistant slots */}
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">默认模型分工（Model Router）</h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    正文生成走「主力正文模型」；所有非正文的额外分析默认走「副手模型」，也可逐项单独覆写。
                  </p>
                </div>
                <button
                  onClick={saveRouter}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
                >
                  <Save className="w-3.5 h-3.5" /> 保存全部配置
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-emerald-300 font-medium block mb-1">主力正文模型 (Main)</label>
                  <select
                    value={cfg.mainEndpointId || ''}
                    onChange={(e) => setCfg({ ...cfg, mainEndpointId: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-zinc-100"
                  >
                    {cfg.endpoints.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.name} ({ep.model})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-sky-300 font-medium block mb-1">默认副手模型 (Assistant)</label>
                  <select
                    value={cfg.assistantEndpointId || ''}
                    onChange={(e) => setCfg({ ...cfg, assistantEndpointId: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-zinc-100"
                  >
                    {cfg.endpoints.map((ep) => (
                      <option key={ep.id} value={ep.id}>
                        {ep.name} ({ep.model})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-800/80">
                <div className="text-xs text-zinc-400 mb-2">子功能独立模型覆写（留空则自动继承默认副手模型）</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {taskItems.map((t) => (
                    <div
                      key={t.key}
                      className="flex items-center justify-between gap-2 bg-zinc-950/70 border border-zinc-800 rounded-xl px-3 py-2"
                    >
                      <span className="text-xs text-zinc-300">{t.label}</span>
                      <select
                        value={cfg.taskOverrides?.[t.key] || ''}
                        onChange={(e) =>
                          setCfg({
                            ...cfg,
                            taskOverrides: { ...cfg.taskOverrides, [t.key]: e.target.value || null },
                          })
                        }
                        className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-zinc-200 max-w-[150px]"
                      >
                        <option value="">跟随副手模型</option>
                        {cfg.endpoints.map((ep) => (
                          <option key={ep.id} value={ep.id}>
                            {ep.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Full User Data ZIP Backup & Restore Card */}
            <div className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-4 flex-wrap">
              <div className="space-y-0.5 flex-1 min-w-[260px]">
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-emerald-400" />
                  全量用户数据打包备份与恢复
                </h3>
                <p className="text-xs text-zinc-400">
                  一键导出或导入完整 <code className="text-emerald-300">data/</code> 压缩包（含 SQLite 数据库与全部角色头像）；导入恢复前会自动保留一份原库快照 <code className="text-zinc-300">rp.sqlite.pre-restore.bak</code>。
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <a
                  href={api.getBackupZipUrl()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出全套数据 (.zip)
                </a>
                <label
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition cursor-pointer ${
                    restoringBackup ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  {restoringBackup ? '正在恢复...' : '导入备份数据 (.zip)'}
                  <input
                    type="file"
                    accept=".zip"
                    className="hidden"
                    disabled={restoringBackup}
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (
                        !window.confirm(
                          `确定从「${file.name}」恢复全量备份吗？\n\n这将会用备份包中的角色卡、世界书、对话、预设与设置覆盖当前数据（系统会自动将当前数据库另存为 rp.sqlite.pre-restore.bak 防误操作）。`
                        )
                      ) {
                        return;
                      }
                      setRestoringBackup(true);
                      try {
                        const res = await api.restoreBackupZip(file);
                        setNotice(res.message);
                        onRefreshAll();
                        setTimeout(() => window.location.reload(), 1200);
                      } catch (err: any) {
                        setNotice(`导入备份失败：${err.message}`);
                      } finally {
                        setRestoringBackup(false);
                      }
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Endpoints list */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-200">API 接口列表</h3>
                <button
                  onClick={addEndpoint}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  <Plus className="w-3.5 h-3.5" /> 添加接口
                </button>
              </div>

              {cfg.endpoints.map((ep) => {
                const fetchedList = fetchedModelsMap[ep.id] || [];
                const testStatus = testResultMap[ep.id];
                const extraOpen = Boolean(expandedExtraMap[ep.id]);
                const cardOpen = Boolean(expandedEndpointMap[ep.id]);
                const isMain = cfg.mainEndpointId === ep.id;
                const isAssistant = cfg.assistantEndpointId === ep.id;

                return (
                  <div key={ep.id} className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                        <button
                          onClick={() => setExpandedEndpointMap((prev) => ({ ...prev, [ep.id]: !cardOpen }))}
                          className="p-1 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                          title={cardOpen ? '收起配置' : '展开编辑配置'}
                        >
                          {cardOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                        </button>
                        <input
                          value={ep.name}
                          onChange={(e) => updateEndpoint(ep.id, { name: e.target.value })}
                          className="text-sm font-semibold bg-transparent text-zinc-100 border-b border-transparent focus:border-indigo-500 focus:outline-none flex-1 min-w-[120px]"
                        />
                        <span className="text-[11px] font-mono text-zinc-400 bg-zinc-950 px-2 py-0.5 rounded border border-zinc-800 hidden sm:inline">
                          {ep.model || '未填模型'}
                        </span>
                        {isMain && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">主力</span>}
                        {isAssistant && <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">副手</span>}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleFetchModels(ep)}
                          disabled={loadingModelsId === ep.id}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-sky-300 disabled:opacity-50"
                          title="从 API 拉取可用模型列表"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${loadingModelsId === ep.id ? 'animate-spin' : ''}`} />
                          获取模型
                        </button>
                        <button
                          onClick={() => handleTestEndpoint(ep)}
                          disabled={testingId === ep.id}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-xs text-emerald-300 disabled:opacity-50"
                          title="发送测试请求检查连通性"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          {testingId === ep.id ? '测试中...' : '测试'}
                        </button>
                        <button
                          onClick={() => duplicateEndpoint(ep)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
                          title="复制此接口配置"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => removeEndpoint(ep.id)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                          title="删除接口"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Test / Fetch Status Banner (visible even when collapsed) */}
                    {testStatus && (
                      <div
                        className={`text-xs px-3 py-2 rounded-xl border ${
                          testStatus.ok
                            ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                            : 'bg-rose-950/50 border-rose-500/30 text-rose-200'
                        }`}
                      >
                        {testStatus.text}
                      </div>
                    )}

                    {cardOpen && (
                      <>
                    {/* Quick URL Auto-Fill Bar */}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-zinc-500 flex items-center gap-1">
                        <Wand2 className="w-3 h-3" /> 一键填充常用地址:
                      </span>
                      {API_PRESET_URLS.map((preset) => (
                        <button
                          key={preset.label}
                          onClick={() =>
                            updateEndpoint(ep.id, {
                              provider: preset.provider,
                              baseUrl: preset.baseUrl,
                              model: ep.model || preset.defaultModel,
                            })
                          }
                          className="px-2 py-0.5 rounded-md bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-zinc-400 block mb-1">协议类型</label>
                        <select
                          value={ep.provider}
                          onChange={(e) => {
                            const nextProvider = e.target.value as 'gemini' | 'openai_compatible';
                            const autoUrl =
                              nextProvider === 'gemini'
                                ? 'https://generativelanguage.googleapis.com'
                                : ep.baseUrl.includes('googleapis.com') || !ep.baseUrl
                                ? 'https://api.openai.com/v1'
                                : ep.baseUrl;
                            updateEndpoint(ep.id, { provider: nextProvider, baseUrl: autoUrl });
                          }}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                        >
                          <option value="gemini">Gemini 官方直连协议</option>
                          <option value="openai_compatible">OpenAI 兼容协议（中转 / 反代 / 通用）</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-zinc-400 block mb-1">
                          模型名称 (Model ID){fetchedList.length > 0 ? ` · 已获取 ${fetchedList.length} 个` : ''}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            value={ep.model}
                            onChange={(e) => updateEndpoint(ep.id, { model: e.target.value })}
                            placeholder="如 gemini-2.5-pro / gemini-2.5-flash"
                            className="flex-1 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                          />
                          {fetchedList.length > 0 && (
                            <select
                              value={fetchedList.includes(ep.model) ? ep.model : ''}
                              onChange={(e) => {
                                if (e.target.value) updateEndpoint(ep.id, { model: e.target.value });
                              }}
                              className="w-40 bg-zinc-950 border border-sky-500/40 rounded-lg px-2 py-2 text-sky-200"
                            >
                              <option value="">选择获取的模型...</option>
                              {fetchedList.map((m) => (
                                <option key={m} value={m}>
                                  {m}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="text-zinc-400 block mb-1">接口地址 (Base URL)</label>
                        <input
                          value={ep.baseUrl}
                          onChange={(e) => updateEndpoint(ep.id, { baseUrl: e.target.value })}
                          placeholder="https://generativelanguage.googleapis.com 或反代地址"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                        />
                      </div>

                      <div>
                        <label className="text-zinc-400 block mb-1">API Key</label>
                        <input
                          type="password"
                          value={ep.apiKey}
                          onChange={(e) => updateEndpoint(ep.id, { apiKey: e.target.value })}
                          placeholder="输入你的 API Key（仅存本地 SQLite）"
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-zinc-200"
                        />
                      </div>
                    </div>

                    {/* Collapsible Extra Parameters */}
                    <div className="pt-1 border-t border-zinc-800/70">
                      <button
                        onClick={() => setExpandedExtraMap((prev) => ({ ...prev, [ep.id]: !extraOpen }))}
                        className="flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                      >
                        {extraOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        附加参数与高级配置（采样参数 / 上下文上限 / 自定义 Header & Body JSON）
                      </button>

                      {extraOpen && (
                        <div className="mt-3 space-y-3 text-xs">
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                            <div>
                              <label className="text-zinc-400 block mb-1">Temperature</label>
                              <input
                                type="number"
                                step="0.05"
                                value={ep.temperature}
                                onChange={(e) => updateEndpoint(ep.id, { temperature: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">Top-P</label>
                              <input
                                type="number"
                                step="0.01"
                                value={ep.topP}
                                onChange={(e) => updateEndpoint(ep.id, { topP: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">Top-K (Gemini)</label>
                              <input
                                type="number"
                                value={ep.topK ?? 0}
                                onChange={(e) => updateEndpoint(ep.id, { topK: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">上下文上限 (Token)</label>
                              <input
                                type="number"
                                step="4096"
                                value={ep.contextLimit}
                                onChange={(e) => updateEndpoint(ep.id, { contextLimit: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">最大输出 Token</label>
                              <input
                                type="number"
                                step="256"
                                value={ep.maxTokens}
                                onChange={(e) => updateEndpoint(ep.id, { maxTokens: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">Frequency Penalty</label>
                              <input
                                type="number"
                                step="0.05"
                                value={ep.frequencyPenalty ?? 0}
                                onChange={(e) => updateEndpoint(ep.id, { frequencyPenalty: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">Presence Penalty</label>
                              <input
                                type="number"
                                step="0.05"
                                value={ep.presencePenalty ?? 0}
                                onChange={(e) => updateEndpoint(ep.id, { presencePenalty: Number(e.target.value) })}
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-zinc-200"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <label className="text-zinc-400 block mb-1">附加请求头 Extra Headers (JSON)</label>
                              <textarea
                                rows={3}
                                value={ep.extraHeaders || ''}
                                onChange={(e) => updateEndpoint(ep.id, { extraHeaders: e.target.value })}
                                placeholder='例如: {"HTTP-Referer": "https://example.com"}'
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 font-mono text-[11px] text-zinc-200"
                              />
                            </div>
                            <div>
                              <label className="text-zinc-400 block mb-1">附加请求体 Extra Body (JSON)</label>
                              <textarea
                                rows={3}
                                value={ep.extraBody || ''}
                                onChange={(e) => updateEndpoint(ep.id, { extraBody: e.target.value })}
                                placeholder='例如: {"reasoning_effort": "medium"} 或 Gemini safetySettings / thinkingConfig'
                                className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 font-mono text-[11px] text-zinc-200"
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'personas' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="text-xs text-zinc-400">每个用户人设都可以自定义绑定 1 本或多本世界书，对话切换到该人设时自动生效。</div>
              <button
                onClick={async () => {
                  await api.createPersona({ name: '新人设', description: '', linkedLorebookIds: [] });
                  onRefreshAll();
                }}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs"
              >
                <Plus className="w-3.5 h-3.5" /> 新建用户人设
              </button>
            </div>
            {personas.map((p) => (
              <PersonaRow key={p.id} persona={p} lorebooks={lorebooks} onSaved={onRefreshAll} />
            ))}
          </div>
        )}

        {tab === 'regex' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex-1 min-w-[220px] flex flex-col items-center justify-center gap-1.5 p-4 border-2 border-dashed border-zinc-700 hover:border-indigo-500 rounded-xl cursor-pointer bg-zinc-900/50">
                <Upload className="w-5 h-5 text-indigo-400" />
                <span className="text-xs text-zinc-200 font-medium">导入 SillyTavern 正则 JSON</span>
                <input
                  type="file"
                  accept=".json"
                  multiple
                  className="hidden"
                  onChange={async (e) => {
                    if (!e.target.files) return;
                    for (const f of Array.from(e.target.files)) await api.importRegex(f);
                    onRefreshAll();
                    setNotice('正则规则已导入');
                  }}
                />
              </label>
              <button
                onClick={async () => {
                  const created = await api.createRegex({
                    name: '新正则规则',
                    findRegex: '/<ooc>[\\s\\S]*?<\\/ooc>/gi',
                    replaceString: '',
                    enabled: true,
                    markdownOnly: true,
                    promptOnly: false,
                    scope: 'global',
                  });
                  onRefreshAll();
                  setEditingRegexId(created.id);
                  setRegexDraft(created);
                  setNotice('已新建正则规则，可展开编辑匹配与替换内容');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium"
              >
                <Plus className="w-4 h-4" /> 手动新建正则
              </button>
            </div>
            <div className="space-y-2.5">
              {regexRules.map((r) => {
                const isEditing = editingRegexId === r.id;
                return (
                <div
                  key={r.id}
                  className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={r.enabled}
                          onChange={async (e) => {
                            await api.updateRegex(r.id, { enabled: e.target.checked });
                            onRefreshAll();
                          }}
                          disabled={r.scope === 'orphaned'}
                          title={r.scope === 'orphaned' ? '遗留资源不生效，请先更改生效范围后再启用' : '启用/停用正则'}
                          className="accent-indigo-500 disabled:opacity-40"
                        />
                        <span className="text-sm font-medium text-zinc-100">{r.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">
                          {r.markdownOnly ? '仅显示过滤' : r.promptOnly ? '仅发送过滤' : '双端生效'}
                        </span>
                        {r.scope === 'orphaned' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950/70 text-amber-300 border border-amber-700/50">
                            遗留资源
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-zinc-400 truncate mt-1">{r.findRegex}</div>
                      {r.scope === 'orphaned' && (
                        <div className="text-[11px] text-amber-300/90 mt-1">
                          {r.legacyInfo
                            ? `原来源：${r.legacyInfo.sourceType === 'character' ? '角色卡' : r.legacyInfo.sourceType === 'preset' ? '预设' : '世界书'}「${r.legacyInfo.sourceName}」 · 删除于 ${new Date(r.legacyInfo.deletedAt).toLocaleString('zh-CN', { hour12: false })}（不生效，请切换范围并手动启用）`
                            : '遗留资源（不生效，请切换范围并手动启用）'}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => {
                          if (isEditing) {
                            setEditingRegexId(null);
                          } else {
                            setEditingRegexId(r.id);
                            setRegexDraft(r);
                          }
                        }}
                        className="px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200"
                      >
                        {isEditing ? '收起' : '编辑'}
                      </button>
                      <button
                        onClick={async () => {
                          if (!window.confirm(`确定删除正则「${r.name}」吗？`)) return;
                          await api.deleteRegex(r.id);
                          if (isEditing) setEditingRegexId(null);
                          onRefreshAll();
                        }}
                        className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-800"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="pt-2 border-t border-zinc-800 space-y-2 text-xs">
                      <input
                        value={regexDraft.name ?? ''}
                        onChange={(e) => setRegexDraft({ ...regexDraft, name: e.target.value })}
                        placeholder="规则名称"
                        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-zinc-100"
                      />
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">匹配正则 (findRegex)</label>
                        <input
                          value={regexDraft.findRegex ?? ''}
                          onChange={(e) => setRegexDraft({ ...regexDraft, findRegex: e.target.value })}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-1.5 font-mono text-zinc-200"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-zinc-400 block mb-1">替换为 (replaceString，留空表示隐藏删除)</label>
                        <textarea
                          rows={4}
                          value={regexDraft.replaceString ?? ''}
                          onChange={(e) => setRegexDraft({ ...regexDraft, replaceString: e.target.value })}
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2 font-mono text-zinc-200"
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <label className="inline-flex items-center gap-1 text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(regexDraft.markdownOnly)}
                              onChange={(e) =>
                                setRegexDraft({ ...regexDraft, markdownOnly: e.target.checked, promptOnly: e.target.checked ? false : regexDraft.promptOnly })
                              }
                              className="accent-indigo-500"
                            />
                            仅显示过滤
                          </label>
                          <label className="inline-flex items-center gap-1 text-zinc-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(regexDraft.promptOnly)}
                              onChange={(e) =>
                                setRegexDraft({ ...regexDraft, promptOnly: e.target.checked, markdownOnly: e.target.checked ? false : regexDraft.markdownOnly })
                              }
                              className="accent-indigo-500"
                            />
                            仅发送过滤
                          </label>
                        </div>
                        <button
                          onClick={async () => {
                            await api.updateRegex(r.id, {
                              name: regexDraft.name,
                              findRegex: regexDraft.findRegex,
                              replaceString: regexDraft.replaceString,
                              markdownOnly: regexDraft.markdownOnly,
                              promptOnly: regexDraft.promptOnly,
                            });
                            setEditingRegexId(null);
                            onRefreshAll();
                            setNotice(`已保存正则「${regexDraft.name || r.name}」`);
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
                        >
                          <Save className="w-3.5 h-3.5" /> 保存规则
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Scoped Regex Selector (Global / Preset / Character) */}
                  <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-zinc-800/70 text-xs">
                    <span className="text-zinc-500">生效范围:</span>
                    <select
                      value={r.scope || 'global'}
                      onChange={async (e) => {
                        const nextScope = e.target.value as 'global' | 'preset' | 'character' | 'orphaned';
                        const defaultTarget =
                          nextScope === 'preset'
                            ? presets[0]?.id || null
                            : nextScope === 'character'
                            ? characters[0]?.id || null
                            : null;
                        await api.updateRegex(r.id, {
                          scope: nextScope,
                          targetId: defaultTarget,
                          ...(nextScope === 'orphaned' ? { enabled: false } : {}),
                        });
                        onRefreshAll();
                      }}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-zinc-200"
                    >
                      <option value="global">全局生效</option>
                      <option value="preset">仅绑定指定预设</option>
                      <option value="character">仅绑定指定角色卡</option>
                      <option value="orphaned">遗留资源（不生效，待重新绑定）</option>
                    </select>

                    {r.scope === 'preset' && (
                      <select
                        value={r.targetId || ''}
                        onChange={async (e) => {
                          await api.updateRegex(r.id, { targetId: e.target.value || null });
                          onRefreshAll();
                        }}
                        className="bg-zinc-950 border border-amber-500/30 rounded-lg px-2 py-1 text-amber-200 max-w-[220px]"
                      >
                        <option value="">选择预设...</option>
                        {presets.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {r.scope === 'character' && (
                      <select
                        value={r.targetId || ''}
                        onChange={async (e) => {
                          await api.updateRegex(r.id, { targetId: e.target.value || null });
                          onRefreshAll();
                        }}
                        className="bg-zinc-950 border border-indigo-500/30 rounded-lg px-2 py-1 text-indigo-200 max-w-[220px]"
                      >
                        <option value="">选择角色卡...</option>
                        {characters.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

const PersonaRow: React.FC<{ persona: Persona; lorebooks: Lorebook[]; onSaved: () => void }> = ({
  persona,
  lorebooks,
  onSaved,
}) => {
  const [name, setName] = useState(persona.name);
  const [desc, setDesc] = useState(persona.description);
  const [isDefault, setIsDefault] = useState(persona.isDefault);
  const [linkedLbIds, setLinkedLbIds] = useState<string[]>(persona.linkedLorebookIds || []);
  const [savedTip, setSavedTip] = useState(false);

  return (
    <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="text-sm font-semibold bg-transparent text-zinc-100 border-b border-zinc-700 focus:border-indigo-500 focus:outline-none"
        />
        <div className="flex items-center gap-2">
          <label className="text-xs text-zinc-300 flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="accent-indigo-500"
            />
            默认
          </label>
          <button
            onClick={async () => {
              await api.updatePersona(persona.id, {
                name,
                description: desc,
                isDefault,
                linkedLorebookIds: linkedLbIds,
              });
              setSavedTip(true);
              setTimeout(() => setSavedTip(false), 1800);
              onSaved();
            }}
            className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs"
          >
            {savedTip ? '已保存 ✓' : '保存'}
          </button>
          <button
            onClick={async () => {
              await api.deletePersona(persona.id);
              onSaved();
            }}
            className="p-1.5 text-zinc-400 hover:text-rose-400"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      <textarea
        rows={3}
        value={desc}
        onChange={(e) => setDesc(e.target.value)}
        placeholder="描述你在故事中的身份、外貌与性格..."
        className="w-full bg-zinc-950 border border-zinc-800 rounded-lg p-2.5 text-xs text-zinc-200"
      />

      {/* Persona Collapsible Lorebook Binding */}
      <LorebookBinder
        title="绑定到此人设的世界书"
        lorebooks={lorebooks}
        selectedIds={linkedLbIds}
        onChange={setLinkedLbIds}
      />
    </div>
  );
};
