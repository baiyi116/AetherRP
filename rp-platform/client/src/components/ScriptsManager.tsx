import React, { useMemo, useRef, useState } from 'react';
import {
  Code2,
  ShieldOff,
  ShieldCheck,
  Upload,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Download,
  Sparkles,
  AlertTriangle,
  Save,
  Loader2,
  Wand2,
  X,
} from 'lucide-react';
import type { CharacterCard, Preset, ScriptItem, ScriptScope } from '../types';
import { api } from '../api';

interface ScriptsManagerProps {
  scripts: ScriptItem[];
  characters: CharacterCard[];
  presets: Preset[];
  globalMuted: boolean;
  isMobileLayout?: boolean;
  onToggleGlobalMute: (muted: boolean) => Promise<void>;
  onScriptsChanged: () => Promise<void>;
}

export const ScriptsManager: React.FC<ScriptsManagerProps> = ({
  scripts,
  characters,
  presets,
  globalMuted,
  isMobileLayout = false,
  onToggleGlobalMute,
  onScriptsChanged,
}) => {
  const [scopeFilter, setScopeFilter] = useState<'all' | ScriptScope>('all');
  const [mobilePage, setMobilePage] = useState<'list' | 'detail'>('list');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(scripts[0]?.id || null);
  const [draft, setDraft] = useState<ScriptItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosisReport, setDiagnosisReport] = useState<string | null>(null);
  const [migratingTarget, setMigratingTarget] = useState<'status_template' | 'plugin' | null>(null);
  const [migrationPreview, setMigrationPreview] = useState<{
    scriptId: string;
    target: 'status_template' | 'plugin';
    draft: Record<string, any>;
  } | null>(null);
  const [applyingMigration, setApplyingMigration] = useState(false);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scripts.filter((s) => {
      if (scopeFilter !== 'all' && s.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.targetName || '').toLowerCase().includes(q) ||
        s.info.toLowerCase().includes(q)
      );
    });
  }, [scripts, scopeFilter, search]);

  const activeScript = useMemo(() => {
    const found = scripts.find((s) => s.id === selectedId) || filtered[0] || null;
    return found;
  }, [scripts, filtered, selectedId]);

  const currentDraft = draft && activeScript && draft.id === activeScript.id ? draft : activeScript;
  const isDirty = Boolean(currentDraft && activeScript && JSON.stringify(currentDraft) !== JSON.stringify(activeScript));

  const selectScript = (item: ScriptItem) => {
    if (selectedId === item.id) {
      if (isMobileLayout) setMobilePage('detail');
      return;
    }
    if (isDirty && !window.confirm('当前脚本存在未保存的修改，确定放弃并切换吗？')) return;
    setSelectedId(item.id);
    setDraft(item);
    setDiagnosisReport(null);
    if (isMobileLayout) setMobilePage('detail');
  };

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleRescan = async () => {
    setScanning(true);
    try {
      const res = await api.rescanEmbeddedScripts();
      await onScriptsChanged();
      flash(
        `已扫描 ${res.scannedCharacters} 张角色卡与 ${res.scannedPresets} 份预设：新增 ${res.added} 条、更新 ${res.updated} 条脚本。`
      );
    } catch (e: any) {
      flash(`扫描失败：${e.message}`);
    } finally {
      setScanning(false);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.importScripts(file, 'global');
      await onScriptsChanged();
      if (res.scripts[0]) {
        setSelectedId(res.scripts[0].id);
        setDraft(res.scripts[0]);
      }
      flash(`成功导入 ${res.count} 条酒馆助手脚本。`);
    } catch (err: any) {
      flash(`导入失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleCreate = async () => {
    const created = await api.createScript({
      name: '新自定义脚本',
      scope: 'global',
      enabled: true,
      content: `// 可直接使用 TavernHelper / eventOn / triggerSlash / toastr\nconsole.log('AetherRP 脚本已启动');\n`,
    });
    await onScriptsChanged();
    setSelectedId(created.id);
    setDraft(created);
    setDiagnosisReport(null);
    flash('已创建新脚本。');
  };

  const handleToggleEnabled = async (item: ScriptItem, enabled: boolean) => {
    await api.updateScript(item.id, { enabled });
    await onScriptsChanged();
    if (draft?.id === item.id) {
      setDraft({ ...draft, enabled });
    }
  };

  const handleSave = async () => {
    if (!currentDraft) return;
    setSaving(true);
    try {
      const updated = await api.updateScript(currentDraft.id, {
        name: currentDraft.name,
        info: currentDraft.info,
        content: currentDraft.content,
        enabled: currentDraft.enabled,
        scope: currentDraft.scope,
        targetId: currentDraft.scope === 'global' ? null : currentDraft.targetId,
        buttonsEnabled: currentDraft.buttonsEnabled,
        buttons: currentDraft.buttons,
      });
      await onScriptsChanged();
      setDraft(updated);
      flash('脚本已保存。');
    } catch (e: any) {
      flash(`保存失败：${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('确定删除这条脚本吗？')) return;
    await api.deleteScript(id);
    await onScriptsChanged();
    if (selectedId === id) {
      setSelectedId(null);
      setDraft(null);
    }
    flash('已删除脚本。');
  };

  const handleDiagnose = async () => {
    if (!currentDraft) return;
    setDiagnosing(true);
    setDiagnosisReport(null);
    try {
      const res = await api.diagnoseScript(currentDraft.id);
      setDiagnosisReport(res.report);
    } catch (e: any) {
      setDiagnosisReport(`诊断失败：${e.message}`);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleStartMigration = async (target: 'status_template' | 'plugin') => {
    if (!currentDraft) return;
    setMigratingTarget(target);
    setMigrationError(null);
    try {
      const res = await api.migrateScriptPreview(currentDraft.id, target);
      setMigrationPreview({
        scriptId: currentDraft.id,
        target: res.target,
        draft: res.draft,
      });
    } catch (e: any) {
      const msg = `生成迁移方案失败：${e.message}`;
      setMigrationError(msg);
      flash(msg);
    } finally {
      setMigratingTarget(null);
    }
  };

  const handleApplyMigration = async (disableOriginal: boolean) => {
    if (!migrationPreview) return;
    setApplyingMigration(true);
    setMigrationError(null);
    try {
      const res = await api.migrateScriptApply(migrationPreview.scriptId, {
        target: migrationPreview.target,
        draft: migrationPreview.draft,
        disableOriginal,
      });
      await onScriptsChanged();
      // Sync local draft's `enabled` flag so clicking Save later won't re-enable the disabled script!
      if (disableOriginal) {
        setDraft((prev) =>
          prev && prev.id === migrationPreview.scriptId ? { ...prev, enabled: false } : prev
        );
      }
      setMigrationPreview(null);
      flash(
        `迁移成功！已入库为「${
          res.target === 'status_template' ? '原生状态模板' : 'AetherSDK 扩展插件'
        }」（作用域：${res.scope}）${disableOriginal ? '，并已自动禁用原脚本' : ''}。`
      );
    } catch (e: any) {
      const msg = `入库失败：${e.message}`;
      setMigrationError(msg);
      flash(msg);
    } finally {
      setApplyingMigration(false);
    }
  };

  const scopeLabel = (s: ScriptItem) => {
    if (s.scope === 'character') return `角色卡: ${s.targetName || '未关联'}`;
    if (s.scope === 'preset') return `预设: ${s.targetName || '未关联'}`;
    if (s.scope === 'orphaned') {
      const srcLabel =
        s.legacyInfo?.sourceType === 'character'
          ? '角色卡'
          : s.legacyInfo?.sourceType === 'preset'
            ? '预设'
            : s.legacyInfo?.sourceType === 'lorebook'
              ? '世界书'
              : '源文件';
      return s.legacyInfo
        ? `遗留 · 原${srcLabel}: ${s.legacyInfo.sourceName}`
        : '遗留资源（不生效）';
    }
    return '全局脚本';
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-zinc-950">
      {/* Top Header + 1-Click Global Mute Banner */}
      <div className="px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
              <Code2 className="w-5 h-5 text-violet-400" />
              脚本管理（独立于正则与扩展插件）
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              自动提取角色卡与预设自带的酒馆助手（TavernHelper）脚本，支持按作用域隔离运行、AI 重复度诊断与写卡一键静音。
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={handleRescan}
              disabled={scanning}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700 transition disabled:opacity-50"
            >
              {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              扫描已有角色卡/预设
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700 transition"
            >
              <Upload className="w-3.5 h-3.5" />
              导入脚本 JSON
            </button>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportFile} />
            <button
              onClick={handleCreate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs text-white font-medium transition"
            >
              <Plus className="w-3.5 h-3.5" />
              新建脚本
            </button>
          </div>
        </div>

        {/* Master 1-Click Mute Switch */}
        <div
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border transition ${
            globalMuted
              ? 'bg-amber-950/40 border-amber-600/60 text-amber-200'
              : 'bg-zinc-900/80 border-zinc-800 text-zinc-300'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {globalMuted ? (
              <ShieldOff className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <div className="text-xs">
              <span className="font-medium">
                {globalMuted ? '全局脚本已静音（写卡纯净模式生效中）' : '脚本沙箱引擎运行中'}
              </span>
              <span className="text-zinc-400 ml-2">
                {globalMuted
                  ? '所有全局、角色卡与预设自带脚本均已暂停加载，便于纯净编写与测试角色卡。'
                  : '在平台内编写角色卡或排查异常时，可一键静音所有脚本，不会修改各脚本的单独开关状态。'}
              </span>
            </div>
          </div>
          <button
            onClick={() => onToggleGlobalMute(!globalMuted)}
            className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              globalMuted
                ? 'bg-amber-500 hover:bg-amber-400 text-zinc-950'
                : 'bg-zinc-800 hover:bg-amber-500/20 text-zinc-200 hover:text-amber-200 border border-zinc-700'
            }`}
          >
            {globalMuted ? '恢复脚本运行' : '一键全局禁用'}
          </button>
        </div>

        {statusMsg && (
          <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-3 py-1.5">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Main Split Pane */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Script List */}
        {(!isMobileLayout || mobilePage === 'list') && (
        <div
          className={
            isMobileLayout
              ? 'flex-1 w-full flex flex-col bg-zinc-900/30 min-h-0'
              : 'w-80 shrink-0 border-r border-zinc-800/80 flex flex-col bg-zinc-900/30'
          }
        >
          <div className="p-3 border-b border-zinc-800/80 space-y-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索脚本名称或所属角色/预设..."
                className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
              />
            </div>
            <div className="flex gap-1 text-[11px]">
              {(
                [
                  ['all', '全部'],
                  ['global', '全局'],
                  ['character', '角色卡'],
                  ['preset', '预设'],
                  ['orphaned', '遗留'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setScopeFilter(k)}
                  className={`flex-1 py-1 rounded-md transition ${
                    scopeFilter === k
                      ? 'bg-violet-600/30 text-violet-200 border border-violet-500/40'
                      : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {filtered.length === 0 ? (
              <div className="text-center py-10 px-4 text-xs text-zinc-500 space-y-2">
                <div>暂无脚本。</div>
                <div>可点击上方「扫描已有角色卡/预设」自动提取已导入卡片与预设的自带脚本。</div>
              </div>
            ) : (
              filtered.map((item) => {
                const isSelected = currentDraft?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => selectScript(item)}
                    className={`p-2.5 rounded-xl border cursor-pointer transition ${
                      isSelected
                        ? 'bg-violet-600/15 border-violet-500/50'
                        : 'bg-zinc-900/50 border-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-100 truncate">{item.name}</div>
                        <div className="text-[10px] text-zinc-400 truncate mt-0.5">{scopeLabel(item)}</div>
                      </div>
                      <label
                        className={`inline-flex items-center shrink-0 mt-0.5 ${item.scope === 'orphaned' ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                        onClick={(e) => e.stopPropagation()}
                        title={item.scope === 'orphaned' ? '遗留资源不生效，请先切换作用域后再启用' : '启用/停用脚本'}
                      >
                        <input
                          type="checkbox"
                          checked={item.enabled}
                          disabled={item.scope === 'orphaned'}
                          onChange={(e) => handleToggleEnabled(item, e.target.checked)}
                          className="accent-violet-500 w-3.5 h-3.5"
                        />
                      </label>
                    </div>
                    {item.nativeOverlapHint && (
                      <div className="mt-1.5 flex items-start gap-1 text-[10px] text-amber-300/90 bg-amber-950/30 border border-amber-800/40 rounded px-1.5 py-1">
                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                        <span className="line-clamp-2">{item.nativeOverlapHint}</span>
                      </div>
                    )}
                    {item.migrationCandidate && (
                      <div className="mt-1.5 flex items-center gap-1 text-[10px] text-sky-300 bg-sky-950/40 border border-sky-700/40 rounded px-1.5 py-0.5">
                        <Wand2 className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          可迁移为
                          {item.migrationCandidate.target === 'status_template' ? '原生状态模板' : 'AetherSDK 插件'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        )}

        {/* Right Script Editor */}
        {(!isMobileLayout || mobilePage === 'detail') && (
        <div className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {isMobileLayout && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90">
              <button
                onClick={() => setMobilePage('list')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-zinc-100"
              >
                ← 返回脚本列表
              </button>
              <span className="text-xs font-semibold text-zinc-200 truncate">{currentDraft?.name || '脚本详情'}</span>
              <span className="w-12" />
            </div>
          )}
          <div className="flex-1 flex flex-col min-w-0 overflow-y-auto p-4 sm:p-6">
          {!currentDraft ? (
            <div className="flex-1 flex items-center justify-center text-sm text-zinc-500">
              请在左侧选择或新建一条脚本
            </div>
          ) : (
            <div className="max-w-4xl w-full space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <input
                  value={currentDraft.name}
                  onChange={(e) => setDraft({ ...currentDraft, name: e.target.value })}
                  className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-sm font-semibold text-zinc-100 focus:outline-none focus:border-violet-500"
                />
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleDiagnose}
                    disabled={diagnosing}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600/20 hover:bg-indigo-600/30 border border-indigo-500/40 text-xs text-indigo-200 transition disabled:opacity-50"
                  >
                    {diagnosing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    AI 兼容性分析
                  </button>
                  <a
                    href={api.getScriptExportUrl(currentDraft.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700 transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出 JSON
                  </a>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs text-white font-medium transition disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? '保存中...' : isDirty ? '保存*' : '保存'}
                    {isDirty && !saving && <span className="text-[10px] px-1 rounded bg-white/20">未保存</span>}
                  </button>
                  <button
                    onClick={() => handleDelete(currentDraft.id)}
                    className="p-2 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-800 hover:border-red-800 text-zinc-400 hover:text-red-300 transition"
                    title="删除脚本"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {currentDraft.nativeOverlapHint && (
                <div className="flex items-start gap-2 text-xs text-amber-200 bg-amber-950/30 border border-amber-700/50 rounded-xl p-3">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-medium">原生功能重叠提示（仅提醒，不强制关闭）</div>
                    <div className="text-amber-200/80 mt-0.5">{currentDraft.nativeOverlapHint}</div>
                  </div>
                </div>
              )}

              {/* Smart Migration Candidate Banner (auto-detected or manual trigger) */}
              <div
                className={`flex items-center justify-between gap-3 flex-wrap rounded-xl border p-3 text-xs ${
                  currentDraft.migrationCandidate
                    ? 'bg-sky-950/35 border-sky-600/50 text-sky-100'
                    : 'bg-zinc-900/50 border-zinc-800 text-zinc-300'
                }`}
              >
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <Wand2 className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="font-medium">
                      {currentDraft.migrationCandidate
                        ? '检测到可迁移脚本（自动继承原角色卡 / 预设 / 世界书绑定）'
                        : 'AI 辅助迁移（可选）'}
                    </div>
                    <div className="text-[11px] text-zinc-400 mt-0.5">
                      {currentDraft.migrationCandidate
                        ? currentDraft.migrationCandidate.reason
                        : '可将此酒馆助手脚本转换为 AetherRP 原生状态模板或标准 AetherSDK 扩展插件，生成后先预览再决定是否入库。'}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() => handleStartMigration('status_template')}
                    disabled={migratingTarget !== null}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition disabled:opacity-50 ${
                      currentDraft.migrationCandidate?.target === 'status_template'
                        ? 'bg-sky-600 hover:bg-sky-500 text-white'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                    }`}
                  >
                    {migratingTarget === 'status_template' && <Loader2 className="w-3 h-3 animate-spin" />}
                    迁移为状态模板
                  </button>
                  <button
                    onClick={() => handleStartMigration('plugin')}
                    disabled={migratingTarget !== null}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition disabled:opacity-50 ${
                      currentDraft.migrationCandidate?.target === 'plugin'
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700'
                    }`}
                  >
                    {migratingTarget === 'plugin' && <Loader2 className="w-3 h-3 animate-spin" />}
                    迁移为扩展插件
                  </button>
                </div>
                {migrationError && (
                  <div className="w-full text-[11px] text-rose-300 bg-rose-950/50 border border-rose-700/50 rounded-lg px-2.5 py-1.5">
                    {migrationError}
                  </div>
                )}
              </div>

              {diagnosisReport && (
                <div className="bg-indigo-950/30 border border-indigo-700/50 rounded-xl p-4 space-y-1.5">
                  <div className="text-xs font-semibold text-indigo-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" />
                    副手模型兼容性诊断报告
                  </div>
                  <div className="text-xs text-zinc-200 whitespace-pre-wrap leading-relaxed">
                    {diagnosisReport}
                  </div>
                </div>
              )}

              {currentDraft.scope === 'orphaned' && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/35 border border-amber-700/50 text-xs text-amber-200 space-y-1">
                  <div className="font-medium">遗留资源（已自动停用，运行时不会生效）</div>
                  {currentDraft.legacyInfo && (
                    <div className="text-[11px] text-amber-300/90">
                      原来源：
                      {currentDraft.legacyInfo.sourceType === 'character'
                        ? '角色卡'
                        : currentDraft.legacyInfo.sourceType === 'preset'
                          ? '预设'
                          : '世界书'}
                      「{currentDraft.legacyInfo.sourceName}」 · 删除于{' '}
                      {new Date(currentDraft.legacyInfo.deletedAt).toLocaleString('zh-CN', { hour12: false })}
                    </div>
                  )}
                  <div className="text-[11px] text-amber-300/75">
                    如需继续使用，请先将下方「作用域」切换为全局/角色卡/预设并保存，再手动勾选启用。
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">作用域</label>
                  <select
                    value={currentDraft.scope}
                    onChange={(e) => {
                      const nextScope = e.target.value as ScriptScope;
                      setDraft({
                        ...currentDraft,
                        scope: nextScope,
                        targetId: nextScope === 'global' || nextScope === 'orphaned' ? null : currentDraft.targetId,
                        enabled: nextScope === 'orphaned' ? false : currentDraft.enabled,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                  >
                    <option value="global">全局脚本（所有对话生效）</option>
                    <option value="character">角色卡专属</option>
                    <option value="preset">预设专属</option>
                    <option value="orphaned">遗留资源（不生效，待重新绑定）</option>
                  </select>
                </div>

                {currentDraft.scope === 'character' && (
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-zinc-400 mb-1">绑定角色卡</label>
                    <select
                      value={currentDraft.targetId || ''}
                      onChange={(e) => setDraft({ ...currentDraft, targetId: e.target.value || null })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                    >
                      <option value="">-- 请选择角色卡 --</option>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {currentDraft.scope === 'preset' && (
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-zinc-400 mb-1">绑定预设</label>
                    <select
                      value={currentDraft.targetId || ''}
                      onChange={(e) => setDraft({ ...currentDraft, targetId: e.target.value || null })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                    >
                      <option value="">-- 请选择预设 --</option>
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
                <label className="block text-[11px] text-zinc-400 mb-1">脚本说明 / 作者备注</label>
                <textarea
                  rows={2}
                  value={currentDraft.info}
                  onChange={(e) => setDraft({ ...currentDraft, info: e.target.value })}
                  placeholder="选填：记录脚本用途或依赖说明..."
                  className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-violet-500"
                />
              </div>

              {currentDraft.buttons && currentDraft.buttons.length > 0 && (
                <div className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-200">
                      脚本快捷按钮（将在对话输入框上方显示）
                    </span>
                    <label className="inline-flex items-center gap-1.5 text-xs text-zinc-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={currentDraft.buttonsEnabled}
                        onChange={(e) => setDraft({ ...currentDraft, buttonsEnabled: e.target.checked })}
                        className="accent-violet-500"
                      />
                      启用快捷按钮栏
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {currentDraft.buttons.map((b, idx) => (
                      <label
                        key={idx}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800/80 border border-zinc-700 text-xs text-zinc-200 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={b.visible}
                          onChange={(e) => {
                            const next = currentDraft.buttons.map((x, i) =>
                              i === idx ? { ...x, visible: e.target.checked } : x
                            );
                            setDraft({ ...currentDraft, buttons: next });
                          }}
                          className="accent-violet-500"
                        />
                        {b.name}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  脚本源码（支持 JS / ES Module / HTML，已注入 TavernHelper / jQuery / Lodash 兼容层）
                </label>
                <textarea
                  rows={16}
                  value={currentDraft.content}
                  onChange={(e) => setDraft({ ...currentDraft, content: e.target.value })}
                  spellCheck={false}
                  className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-violet-500"
                />
              </div>
            </div>
          )}
          </div>
        </div>
        )}
      </div>
      {/* Migration Preview Confirmation Modal */}
      {migrationPreview && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[85vh] bg-zinc-950 border border-sky-600/50 rounded-2xl shadow-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 bg-zinc-900 border-b border-zinc-800 flex items-center justify-between">
              <div className="text-xs font-semibold text-zinc-100 flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-sky-400" />
                迁移预览确认 →{' '}
                {migrationPreview.target === 'status_template' ? '原生状态模板' : 'AetherSDK 扩展插件'}
              </div>
              <button
                onClick={() => setMigrationPreview(null)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3 text-xs">
              {migrationPreview.draft.summary && (
                <div className="p-3 rounded-xl bg-sky-950/30 border border-sky-700/40 text-sky-200">
                  {migrationPreview.draft.summary}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">名称</label>
                  <input
                    value={migrationPreview.draft.name || ''}
                    onChange={(e) =>
                      setMigrationPreview({
                        ...migrationPreview,
                        draft: { ...migrationPreview.draft, name: e.target.value },
                      })
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">继承的作用域绑定</label>
                  <div className="px-2.5 py-1.5 rounded-lg bg-zinc-900/60 border border-zinc-800 text-emerald-300 truncate">
                    {migrationPreview.draft.scope === 'character'
                      ? `角色卡专属：${migrationPreview.draft.targetName || migrationPreview.draft.targetId}`
                      : migrationPreview.draft.scope === 'preset'
                      ? `预设专属：${migrationPreview.draft.targetName || migrationPreview.draft.targetId}`
                      : '全局生效'}
                  </div>
                </div>
              </div>

              {migrationPreview.target === 'status_template' ? (
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">后台状态分析规则（可微调）</label>
                  <textarea
                    rows={8}
                    value={migrationPreview.draft.analysisPrompt || ''}
                    onChange={(e) =>
                      setMigrationPreview({
                        ...migrationPreview,
                        draft: { ...migrationPreview.draft, analysisPrompt: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-100"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    生成的 AetherSDK 插件源码（槽位：{migrationPreview.draft.slot}）
                  </label>
                  <textarea
                    rows={10}
                    value={migrationPreview.draft.htmlContent || ''}
                    onChange={(e) =>
                      setMigrationPreview({
                        ...migrationPreview,
                        draft: { ...migrationPreview.draft, htmlContent: e.target.value },
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-100"
                  />
                </div>
              )}
            </div>
            <div className="px-5 py-3 bg-zinc-900 border-t border-zinc-800 flex items-center justify-end gap-2">
              <button
                onClick={() => setMigrationPreview(null)}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300"
              >
                取消
              </button>
              <button
                onClick={() => handleApplyMigration(false)}
                disabled={applyingMigration}
                className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-100 border border-zinc-700 disabled:opacity-50"
              >
                仅入库（保留原脚本）
              </button>
              <button
                onClick={() => handleApplyMigration(true)}
                disabled={applyingMigration}
                className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-medium disabled:opacity-50"
              >
                {applyingMigration ? '入库中...' : '确认入库并禁用原脚本（推荐）'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
