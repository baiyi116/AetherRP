import React, { useMemo, useRef, useState } from 'react';
import {
  Puzzle,
  Upload,
  Plus,
  Download,
  Save,
  Trash2,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Shield,
} from 'lucide-react';
import type { CharacterCard, PluginItem, PluginPermission, PluginSlot, Preset } from '../types';
import { api } from '../api';

interface PluginsManagerProps {
  plugins: PluginItem[];
  characters: CharacterCard[];
  presets: Preset[];
  isMobileLayout?: boolean;
  onPluginsChanged: () => Promise<void>;
}

const SLOT_LABELS: Record<PluginSlot, string> = {
  floating_widget: '桌面浮窗（桌面宠物风格）',
  side_tab: '对话右侧抽屉面板',
  toolbar_button: '对话顶栏弹窗按钮',
};

const ALL_PERMS: Array<{ id: PluginPermission; label: string }> = [
  { id: 'read_chat', label: '读取当前对话上下文' },
  { id: 'set_input', label: '填入对话输入框' },
  { id: 'send_message', label: '直接发送对话消息' },
  { id: 'read_variables', label: '读取变量状态' },
  { id: 'storage', label: '持久化插件本地存储' },
];

const STARTER_PLUGIN_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  body { font-family: system-ui, sans-serif; background: #121216; color: #e4e4e7; padding: 14px; font-size: 12px; }
  button { background: #4f46e5; color: white; border: none; border-radius: 8px; padding: 6px 12px; cursor: pointer; }
</style>
</head>
<body>
  <h3 style="margin-bottom:8px;">✨ 我的自定义插件</h3>
  <p id="info" style="color:#a1a1aa;margin-bottom:10px;"></p>
  <button onclick="hello()">向输入框发送问候</button>
<script>
  const ctx = window.AetherSDK?.getContext() || {};
  document.getElementById('info').textContent = '当前角色：' + (ctx.characterName || '未打开对话');
  function hello() {
    window.AetherSDK?.setInput('（由自定义插件填入的快捷动作）');
    window.AetherSDK?.showToast('已写入输入框！');
  }
</script>
</body>
</html>`;

export const PluginsManager: React.FC<PluginsManagerProps> = ({
  plugins,
  characters,
  presets,
  isMobileLayout = false,
  onPluginsChanged,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(plugins[0]?.id || null);
  const [mobilePage, setMobilePage] = useState<'list' | 'detail'>('list');
  const [draft, setDraft] = useState<PluginItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSdkDocs, setShowSdkDocs] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const activePlugin = useMemo(
    () => plugins.find((p) => p.id === selectedId) || plugins[0] || null,
    [plugins, selectedId]
  );
  const current = draft && activePlugin && draft.id === activePlugin.id ? draft : activePlugin;
  const isDirty = Boolean(current && activePlugin && JSON.stringify(current) !== JSON.stringify(activePlugin));

  const flash = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await api.importPlugin(file);
      await onPluginsChanged();
      setSelectedId(res.plugin.id);
      setDraft(res.plugin);
      flash(res.updated ? `已更新插件「${res.plugin.name}」` : `已安装插件「${res.plugin.name}」`);
    } catch (err: any) {
      flash(`导入失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleCreate = async () => {
    const created = await api.createPlugin({
      name: '新扩展插件',
      icon: '✨',
      slot: 'floating_widget',
      permissions: ['read_chat', 'set_input', 'storage'],
      description: '基于 AetherSDK 的自定义沙箱插件',
      htmlContent: STARTER_PLUGIN_HTML,
    });
    await onPluginsChanged();
    setSelectedId(created.id);
    setDraft(created);
    flash('已创建新扩展插件（含 AetherSDK 示例模板）。');
  };

  const handleToggleEnabled = async (item: PluginItem, enabled: boolean) => {
    await api.updatePlugin(item.id, { enabled });
    await onPluginsChanged();
    if (draft?.id === item.id) setDraft({ ...draft, enabled });
  };

  const handleSave = async () => {
    if (!current) return;
    setSaving(true);
    try {
      const saved = await api.updatePlugin(current.id, {
        name: current.name,
        version: current.version,
        author: current.author,
        description: current.description,
        icon: current.icon,
        enabled: current.enabled,
        slot: current.slot,
        scope: current.scope || 'global',
        targetId: (current.scope || 'global') === 'global' ? null : current.targetId || null,
        permissions: current.permissions,
        htmlContent: current.htmlContent,
      });
      await onPluginsChanged();
      setDraft(saved);
      flash('插件已保存并实时生效。');
    } catch (e: any) {
      flash(`保存失败：${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: PluginItem) => {
    if (!window.confirm(`确定卸载插件「${item.name}」吗？`)) return;
    await api.deletePlugin(item.id);
    await onPluginsChanged();
    if (selectedId === item.id) {
      setSelectedId(null);
      setDraft(null);
    }
    flash('已卸载插件。');
  };

  const togglePerm = (perm: PluginPermission) => {
    if (!current) return;
    const has = current.permissions.includes(perm);
    const next = has ? current.permissions.filter((p) => p !== perm) : [...current.permissions, perm];
    setDraft({ ...current, permissions: next });
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-zinc-950">
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50 space-y-3">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-lg font-semibold text-zinc-100 flex items-center gap-2">
              <Puzzle className="w-5 h-5 text-emerald-400" />
              扩展插件中心（独立于脚本管理）
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              基于沙箱化的 <code className="text-emerald-300">AetherSDK</code> 协议，支持挂载到桌面浮窗、对话右侧抽屉与顶栏按钮，按权限隔离运行。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowSdkDocs((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700 transition"
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
              AetherSDK 速查
              {showSdkDocs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
            <button
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700 transition"
            >
              <Upload className="w-3.5 h-3.5" />
              导入插件包 (.json)
            </button>
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImport} />
            <button
              onClick={handleCreate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs text-white font-medium transition"
            >
              <Plus className="w-3.5 h-3.5" />
              新建插件
            </button>
          </div>
        </div>

        {showSdkDocs && (
          <div className="p-3.5 rounded-xl bg-zinc-900 border border-emerald-800/50 text-xs text-zinc-300 space-y-1.5 font-mono">
            <div className="text-emerald-300 font-sans font-semibold">window.AetherSDK v1.0 沙箱接口速查</div>
            <div>• <code>AetherSDK.getContext()</code> → 获取 <code>{`{ chatId, characterName, userName, messageCount, lastMessage }`}</code>（需 read_chat）</div>
            <div>• <code>AetherSDK.setInput(text)</code> → 将文本填入对话输入框（需 set_input）</div>
            <div>• <code>AetherSDK.sendMessage(text)</code> → 直接向当前对话发送消息（需 send_message）</div>
            <div>• <code>AetherSDK.storage.get(key) / set(key, value)</code> → 持久化插件数据到 SQLite（需 storage）</div>
            <div>• <code>AetherSDK.on('chat_updated', ctx =&gt; ...)</code> → 监听对话切换与新消息事件</div>
            <div>• <code>AetherSDK.showToast(msg)</code> → 在对话页弹出轻提示</div>
          </div>
        )}

        {statusMsg && (
          <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-800/50 rounded-lg px-3 py-1.5">
            {statusMsg}
          </div>
        )}
      </div>

      {/* Main Split Pane */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left List */}
        {(!isMobileLayout || mobilePage === 'list') && (
        <div
          className={
            isMobileLayout
              ? 'flex-1 w-full bg-zinc-900/30 p-3 space-y-2 overflow-y-auto'
              : 'w-80 shrink-0 border-r border-zinc-800/80 bg-zinc-900/30 p-3 space-y-2 overflow-y-auto'
          }
        >
          {plugins.map((item) => {
            const isSelected = current?.id === item.id;
            return (
              <div
                key={item.id}
                onClick={() => {
                  if (selectedId === item.id) {
                    if (isMobileLayout) setMobilePage('detail');
                    return;
                  }
                  if (isDirty && !window.confirm('当前插件存在未保存的修改，确定放弃并切换吗？')) return;
                  setSelectedId(item.id);
                  setDraft(item);
                  if (isMobileLayout) setMobilePage('detail');
                }}
                className={`p-3 rounded-xl border cursor-pointer transition ${
                  isSelected
                    ? 'bg-emerald-600/15 border-emerald-500/50'
                    : 'bg-zinc-900/50 border-zinc-800/80 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-lg shrink-0">{item.icon}</span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-zinc-100 truncate flex items-center gap-1.5">
                        {item.name}
                        {item.isBuiltin && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-emerald-300">
                            官方示例
                          </span>
                        )}
                        {item.scope === 'orphaned' && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950/70 text-amber-300 border border-amber-700/50">
                            遗留
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        {SLOT_LABELS[item.slot]}
                        {item.scope === 'orphaned' && item.legacyInfo && (
                          <span className="text-amber-400/90 ml-1">· 原来源: {item.legacyInfo.sourceName}</span>
                        )}
                      </div>
                    </div>
                  </div>
                  <label
                    onClick={(e) => e.stopPropagation()}
                    className={`shrink-0 mt-1 ${item.scope === 'orphaned' ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
                    title={item.scope === 'orphaned' ? '遗留资源不生效，请先切换作用域后再启用' : '启用/停用插件'}
                  >
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      disabled={item.scope === 'orphaned'}
                      onChange={(e) => handleToggleEnabled(item, e.target.checked)}
                      className="accent-emerald-500 w-3.5 h-3.5"
                    />
                  </label>
                </div>
                {item.description && (
                  <p className="text-[11px] text-zinc-400 mt-2 line-clamp-2">{item.description}</p>
                )}
              </div>
            );
          })}
        </div>
        )}

        {/* Right Editor */}
        {(!isMobileLayout || mobilePage === 'detail') && (
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {isMobileLayout && (
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-800 bg-zinc-900/90">
              <button
                onClick={() => setMobilePage('list')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-800 text-xs text-zinc-100"
              >
                ← 返回插件列表
              </button>
              <span className="text-xs font-semibold text-zinc-200 truncate">{current?.name || '插件详情'}</span>
              <span className="w-12" />
            </div>
          )}
          <div className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-6">
          {!current ? (
            <div className="h-full flex items-center justify-center text-sm text-zinc-500">
              请在左侧选择一个扩展插件
            </div>
          ) : (
            <div className="max-w-4xl w-full space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                  <input
                    value={current.icon}
                    onChange={(e) => setDraft({ ...current, icon: e.target.value })}
                    className="w-12 text-center py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-base"
                    title="图标 Emoji"
                  />
                  <input
                    value={current.name}
                    onChange={(e) => setDraft({ ...current, name: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-sm font-semibold text-zinc-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={api.getPluginExportUrl(current.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
                  >
                    <Download className="w-3.5 h-3.5" />
                    导出插件包
                  </a>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs text-white font-medium disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? '保存中...' : isDirty ? '保存*' : '保存'}
                    {isDirty && !saving && <span className="text-[10px] px-1 rounded bg-white/20">未保存</span>}
                  </button>
                  <button
                    onClick={() => handleDelete(current)}
                    className="p-2 rounded-lg bg-zinc-900 hover:bg-red-950/60 border border-zinc-800 hover:border-red-800 text-zinc-400 hover:text-red-300"
                    title="卸载插件"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {current.scope === 'orphaned' && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/35 border border-amber-700/50 text-xs text-amber-200 space-y-1">
                  <div className="font-medium">遗留资源（已自动停用，运行时不会加载）</div>
                  {current.legacyInfo && (
                    <div className="text-[11px] text-amber-300/90">
                      原来源：
                      {current.legacyInfo.sourceType === 'character'
                        ? '角色卡'
                        : current.legacyInfo.sourceType === 'preset'
                          ? '预设'
                          : '世界书'}
                      「{current.legacyInfo.sourceName}」 · 删除于{' '}
                      {new Date(current.legacyInfo.deletedAt).toLocaleString('zh-CN', { hour12: false })}
                    </div>
                  )}
                  <div className="text-[11px] text-amber-300/75">
                    如需继续使用，请先将下方「生效作用域」改为全局/角色卡/预设并保存，再手动勾选启用。
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">挂载槽位（Slot）</label>
                  <select
                    value={current.slot}
                    onChange={(e) => setDraft({ ...current, slot: e.target.value as PluginSlot })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                  >
                    <option value="floating_widget">桌面浮窗（桌面宠物风格）</option>
                    <option value="side_tab">对话右侧抽屉面板</option>
                    <option value="toolbar_button">对话顶栏弹窗按钮</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">作者</label>
                  <input
                    value={current.author}
                    onChange={(e) => setDraft({ ...current, author: e.target.value })}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">版本 / Manifest ID</label>
                  <div className="flex gap-2">
                    <input
                      value={current.version}
                      onChange={(e) => setDraft({ ...current, version: e.target.value })}
                      className="w-20 px-2 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                    />
                    <input
                      value={current.manifestId}
                      readOnly
                      className="flex-1 px-2 py-1.5 rounded-lg bg-zinc-900/50 border border-zinc-800/60 text-xs text-zinc-500 font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">生效作用域（支持与角色卡/预设绑定）</label>
                  <select
                    value={current.scope || 'global'}
                    onChange={(e) => {
                      const nextScope = e.target.value as 'global' | 'character' | 'preset' | 'orphaned';
                      setDraft({
                        ...current,
                        scope: nextScope,
                        targetId: nextScope === 'global' || nextScope === 'orphaned' ? null : current.targetId || null,
                        enabled: nextScope === 'orphaned' ? false : current.enabled,
                      });
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
                  >
                    <option value="global">全局（所有对话生效）</option>
                    <option value="character">仅绑定指定角色卡</option>
                    <option value="preset">仅绑定指定预设</option>
                    <option value="orphaned">遗留资源（不生效，待重新绑定）</option>
                  </select>
                </div>
                {current.scope === 'character' && (
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-zinc-400 mb-1">绑定角色卡</label>
                    <select
                      value={current.targetId || ''}
                      onChange={(e) => setDraft({ ...current, targetId: e.target.value || null })}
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
                {current.scope === 'preset' && (
                  <div className="md:col-span-2">
                    <label className="block text-[11px] text-zinc-400 mb-1">绑定预设</label>
                    <select
                      value={current.targetId || ''}
                      onChange={(e) => setDraft({ ...current, targetId: e.target.value || null })}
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
                <label className="block text-[11px] text-zinc-400 mb-1">插件简介</label>
                <input
                  value={current.description}
                  onChange={(e) => setDraft({ ...current, description: e.target.value })}
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200"
                />
              </div>

              <div className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-2">
                <div className="text-xs font-medium text-zinc-200 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-emerald-400" />
                  沙箱权限控制（未勾选的 AetherSDK 接口会被拦截）
                </div>
                <div className="flex flex-wrap gap-2">
                  {ALL_PERMS.map((p) => (
                    <label
                      key={p.id}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-800/80 border border-zinc-700 text-xs text-zinc-200 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={current.permissions.includes(p.id)}
                        onChange={() => togglePerm(p.id)}
                        className="accent-emerald-500"
                      />
                      {p.label}
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-400 mb-1">
                  插件界面与逻辑源码（独立 HTML 文档，已自动注入 <code>window.AetherSDK</code>）
                </label>
                <textarea
                  rows={16}
                  value={current.htmlContent}
                  onChange={(e) => setDraft({ ...current, htmlContent: e.target.value })}
                  spellCheck={false}
                  className="w-full px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800 font-mono text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
};
