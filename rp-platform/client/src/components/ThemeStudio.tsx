import React, { useEffect, useState } from 'react';
import {
  Palette,
  Code2,
  Sliders,
  Plus,
  Trash2,
  Download,
  Upload,
  Save,
  Image as ImageIcon,
  Check,
} from 'lucide-react';
import type { CharacterCard, TransportPipelineConfig, UiThemeConfig, UiThemeProfile } from '../types';
import { api } from '../api';
import { applyUiThemeToDocument } from '../utils/themeEngine';

interface Props {
  themeConfig: UiThemeConfig;
  characters: CharacterCard[];
  isMobileLayout?: boolean;
  onThemeConfigChanged: (next: UiThemeConfig) => void;
}

const FONT_OPTIONS = [
  { label: '系统默认无衬线（清晰现代）', value: 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' },
  { label: '宋体 / 衬线（小说书页感）', value: '"Songti SC", "Noto Serif SC", "SimSun", Georgia, serif' },
  { label: '楷体（柔和文学风）', value: '"Kaiti SC", "KaiTi", "STKaiti", serif' },
  { label: '等宽字体（终端/赛博风）', value: '"JetBrains Mono", "Cascadia Code", Consolas, monospace' },
];

export const ThemeStudio: React.FC<Props> = ({
  themeConfig,
  characters,
  isMobileLayout = false,
  onThemeConfigChanged,
}) => {
  const [tab, setTab] = useState<'theme' | 'css' | 'transport'>('theme');
  const [cssTarget, setCssTarget] = useState<'desktop' | 'mobile'>(isMobileLayout ? 'mobile' : 'desktop');
  const [draft, setDraft] = useState<UiThemeConfig>(themeConfig);
  const [transportCfg, setTransportCfg] = useState<TransportPipelineConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedCharForBg, setSelectedCharForBg] = useState<string>('');

  useEffect(() => {
    setDraft(themeConfig);
  }, [themeConfig]);

  useEffect(() => {
    setCssTarget(isMobileLayout ? 'mobile' : 'desktop');
  }, [isMobileLayout]);

  useEffect(() => {
    api.getTransportConfig().then(setTransportCfg).catch(() => {});
  }, []);

  const activeTheme = draft.themes.find((t) => t.id === draft.activeThemeId) || draft.themes[0];

  // Live preview whenever activeTheme or layout orientation changes
  useEffect(() => {
    if (activeTheme) {
      applyUiThemeToDocument(activeTheme, selectedCharForBg || null, isMobileLayout);
    }
  }, [activeTheme, selectedCharForBg, isMobileLayout]);

  const patchActiveTheme = (patch: Partial<UiThemeProfile>) => {
    if (!activeTheme) return;
    setDraft((prev) => ({
      ...prev,
      themes: prev.themes.map((t) => (t.id === activeTheme.id ? { ...t, ...patch } : t)),
    }));
  };

  const handleSaveThemes = async () => {
    setSaving(true);
    try {
      const saved = await api.saveUiThemes(draft);
      onThemeConfigChanged(saved);
      setNotice('外观主题与自定义 CSS 已保存并全局生效');
      setTimeout(() => setNotice(null), 2600);
    } catch (e: any) {
      setNotice(`保存失败: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTransport = async () => {
    if (!transportCfg) return;
    if (transportCfg.extraRequestJson.trim()) {
      try {
        JSON.parse(transportCfg.extraRequestJson);
      } catch {
        setNotice('附加请求 JSON 格式不合法，请检查引号与逗号');
        return;
      }
    }
    setSaving(true);
    try {
      const saved = await api.saveTransportConfig(transportCfg);
      setTransportCfg(saved);
      setNotice('发包管线高级配置已保存');
      setTimeout(() => setNotice(null), 2600);
    } catch (e: any) {
      setNotice(`保存失败: ${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleCreateCustomTheme = () => {
    if (!activeTheme) return;
    const newId = `custom-${Date.now()}`;
    const copy: UiThemeProfile = {
      ...activeTheme,
      id: newId,
      name: `${activeTheme.name.replace(/（默认）|（副本）/g, '')}（自定义）`,
      isBuiltin: false,
      characterBgMap: { ...(activeTheme.characterBgMap || {}) },
    };
    setDraft((prev) => ({
      activeThemeId: newId,
      themes: [...prev.themes, copy],
    }));
  };

  const handleDeleteTheme = (id: string) => {
    const target = draft.themes.find((t) => t.id === id);
    if (!target || target.isBuiltin) return;
    const nextThemes = draft.themes.filter((t) => t.id !== id);
    setDraft({
      activeThemeId: draft.activeThemeId === id ? nextThemes[0]?.id || '' : draft.activeThemeId,
      themes: nextThemes,
    });
  };

  const handleExportTheme = () => {
    if (!activeTheme) return;
    const blob = new Blob([JSON.stringify(activeTheme, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTheme.name.replace(/[\\/:*?"<>|]/g, '_')}.aether-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportTheme = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const rawText = String(reader.result || '');
        const targetOrientation: 'desktop' | 'mobile' = isMobileLayout ? 'mobile' : 'desktop';
        const targetLabel = targetOrientation === 'mobile' ? '竖版（移动端）' : '横版（桌面端）';

        // Direct .css file import -> binds strictly to current orientation (desktop vs mobile)
        if (/\.css$/i.test(file.name)) {
          if (targetOrientation === 'mobile') {
            patchActiveTheme({ mobileCustomCss: rawText });
          } else {
            patchActiveTheme({ desktopCustomCss: rawText, customCss: rawText });
          }
          setCssTarget(targetOrientation);
          setNotice(`已导入 CSS 并绑定到【${targetLabel}】，点击右上角保存即可持久化`);
          return;
        }

        const parsed = JSON.parse(rawText) as Partial<UiThemeProfile>;
        if (!parsed || typeof parsed !== 'object') throw new Error('无效 JSON');
        const newId = `imported-${Date.now()}`;
        const importedCss = parsed.customCss || '';
        const merged: UiThemeProfile = {
          ...(activeTheme || draft.themes[0]),
          ...parsed,
          id: newId,
          name: parsed.name || file.name.replace(/\.json$/i, ''),
          isBuiltin: false,
          desktopCustomCss:
            parsed.desktopCustomCss !== undefined
              ? parsed.desktopCustomCss
              : targetOrientation === 'desktop'
              ? importedCss
              : activeTheme?.desktopCustomCss ?? activeTheme?.customCss ?? '',
          mobileCustomCss:
            parsed.mobileCustomCss !== undefined
              ? parsed.mobileCustomCss
              : targetOrientation === 'mobile'
              ? importedCss
              : activeTheme?.mobileCustomCss ?? '',
        };
        setDraft((prev) => ({
          activeThemeId: newId,
          themes: [...prev.themes, merged],
        }));
        setCssTarget(targetOrientation);
        setNotice(`已导入主题「${merged.name}」（CSS 已绑定至${targetLabel}），点击右上角保存即可持久化`);
      } catch (e: any) {
        setNotice(`导入失败: ${e.message}`);
      }
    };
    reader.readAsText(file);
  };

  const handleUploadWallpaper = (file: File, forCharacterId?: string) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (forCharacterId) {
        patchActiveTheme({
          characterBgMap: { ...(activeTheme?.characterBgMap || {}), [forCharacterId]: dataUrl },
        });
      } else {
        patchActiveTheme({ bgImageDataUrl: dataUrl });
      }
    };
    reader.readAsDataURL(file);
  };

  if (!activeTheme) return null;

  return (
    <div className="h-full flex flex-col bg-zinc-950 text-zinc-100">
      {/* Header */}
      <div className="px-6 py-4 border-b border-zinc-800/80 bg-zinc-900/50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-fuchsia-600/20 border border-fuchsia-500/30 flex items-center justify-center text-fuchsia-300">
            <Palette className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-100">外观主题 & 开放框架工作室</h1>
            <p className="text-xs text-zinc-400">
              自由定制配色、小说/气泡排版、角色专属壁纸、全局自定义 CSS 与发包管线规则（实时预览）
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {notice && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-emerald-200">
              {notice}
            </span>
          )}
          <button
            onClick={tab === 'transport' ? handleSaveTransport : handleSaveThemes}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-xs text-white font-medium transition"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? '保存中...' : '保存配置'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 py-2.5 border-b border-zinc-800/70 bg-zinc-900/30 flex items-center gap-2">
        {[
          { id: 'theme', label: '🎨 主题排版与壁纸', icon: Palette },
          { id: 'css', label: '🧩 自定义 CSS & 主题包', icon: Code2 },
          { id: 'transport', label: '🔌 发包管线高级配置', icon: Sliders },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as any)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
              tab === t.id
                ? 'bg-indigo-600/25 border border-indigo-500/50 text-indigo-200'
                : 'bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {tab === 'theme' && (
          <div className="max-w-5xl mx-auto space-y-5">
            {/* Device Layout Mode Switcher (Auto / Desktop / Mobile) */}
            <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-zinc-100">📱 设备界面布局模式</div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  自动响应会在手机竖屏（&lt;768px）切换为侧滑导航抽屉 + 状态栏/导演台全屏弹窗；也可手动锁定桌面端或移动端样式。
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {([
                  { id: 'auto', label: '🔄 自动响应' },
                  { id: 'desktop', label: '🖥️ 桌面端' },
                  { id: 'mobile', label: '📱 移动端' },
                ] as const).map((m) => {
                  const active = (draft.deviceLayoutMode || 'auto') === m.id;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        const nextCfg: UiThemeConfig = { ...draft, deviceLayoutMode: m.id };
                        setDraft(nextCfg);
                        onThemeConfigChanged(nextCfg);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs border transition ${
                        active
                          ? 'bg-indigo-600/30 border-indigo-500/60 text-indigo-100 font-medium'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Theme Picker */}
            <div className="lg:col-span-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">主题方案 ({draft.themes.length})</h2>
                <button
                  onClick={handleCreateCustomTheme}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-[11px] text-zinc-200"
                >
                  <Plus className="w-3 h-3" /> 复制新建
                </button>
              </div>
              <div className="space-y-2">
                {draft.themes.map((t) => {
                  const isActive = t.id === activeTheme.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() => setDraft((prev) => ({ ...prev, activeThemeId: t.id }))}
                      className={`p-3 rounded-xl border cursor-pointer flex items-center justify-between gap-2 transition ${
                        isActive
                          ? 'bg-indigo-950/40 border-indigo-500/60 text-zinc-100'
                          : 'bg-zinc-900/60 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-5 h-5 rounded-full border border-white/20 shrink-0"
                          style={{ background: `linear-gradient(135deg, ${t.chatBg}, ${t.accentColor})` }}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-medium truncate">{t.name}</div>
                          <div className="text-[10px] text-zinc-500">
                            {t.layoutMode === 'novel' ? '小说书页流' : '对话气泡流'} · {t.fontSize}px
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {isActive && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                        {!t.isBuiltin && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteTheme(t.id);
                            }}
                            className="p-1 rounded hover:bg-rose-950/60 text-zinc-500 hover:text-rose-400"
                            title="删除自定义主题"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Visual Editor */}
            <div className="lg:col-span-8 space-y-4">
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">主题名称</label>
                    <input
                      value={activeTheme.name}
                      onChange={(e) => patchActiveTheme({ name: e.target.value })}
                      className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">正文排版形态</label>
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        { id: 'bubble', label: '💬 对话气泡流' },
                        { id: 'novel', label: '📖 小说书页流' },
                      ] as const).map((m) => (
                        <button
                          key={m.id}
                          onClick={() => patchActiveTheme({ layoutMode: m.id })}
                          className={`py-1.5 rounded-lg text-xs border transition ${
                            activeTheme.layoutMode === m.id
                              ? 'bg-indigo-600/25 border-indigo-500/60 text-indigo-200 font-medium'
                              : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Colors */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { key: 'chatBg', label: '聊天底色' },
                    { key: 'textColor', label: '正文文字' },
                    { key: 'accentColor', label: '主题强调色' },
                    { key: 'aiBubbleBg', label: 'AI 气泡底色' },
                    { key: 'userBubbleBg', label: '用户气泡底色' },
                  ].map((c) => (
                    <div key={c.key}>
                      <label className="block text-[11px] text-zinc-400 mb-1">{c.label}</label>
                      <input
                        value={(activeTheme as any)[c.key] || ''}
                        onChange={(e) => patchActiveTheme({ [c.key]: e.target.value } as any)}
                        className="w-full px-2 py-1 rounded-lg bg-zinc-950 border border-zinc-800 text-[11px] font-mono text-zinc-200"
                      />
                    </div>
                  ))}
                </div>

                {/* Typography */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">正文字体</label>
                    <select
                      value={activeTheme.fontFamily}
                      onChange={(e) => patchActiveTheme({ fontFamily: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200"
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.label} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">字号 ({activeTheme.fontSize}px)</label>
                      <input
                        type="range"
                        min={12}
                        max={22}
                        value={activeTheme.fontSize}
                        onChange={(e) => patchActiveTheme({ fontSize: Number(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">行距 ({activeTheme.lineHeight})</label>
                      <input
                        type="range"
                        min={1.4}
                        max={2.2}
                        step={0.05}
                        value={activeTheme.lineHeight}
                        onChange={(e) => patchActiveTheme({ lineHeight: Number(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">列宽 ({activeTheme.chatMaxWidth})</label>
                      <input
                        type="range"
                        min={640}
                        max={1200}
                        step={20}
                        value={activeTheme.chatMaxWidth}
                        onChange={(e) => patchActiveTheme({ chatMaxWidth: Number(e.target.value) })}
                        className="w-full accent-indigo-500"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Wallpaper & Per-Character Wallpaper */}
              <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                    <ImageIcon className="w-4 h-4 text-fuchsia-400" />
                    聊天背景壁纸（支持全局 + 按角色卡独立绑定）
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <label className="block text-[11px] text-zinc-400">全局默认壁纸</label>
                    <div className="flex items-center gap-2">
                      <label className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer">
                        上传图片
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => e.target.files?.[0] && handleUploadWallpaper(e.target.files[0])}
                        />
                      </label>
                      {activeTheme.bgImageDataUrl && (
                        <button
                          onClick={() => patchActiveTheme({ bgImageDataUrl: '' })}
                          className="px-2.5 py-1.5 rounded-lg bg-rose-950/60 text-xs text-rose-300"
                        >
                          清除壁纸
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        壁纸透明度 ({Math.round(activeTheme.bgOpacity * 100)}%)
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={0.85}
                        step={0.05}
                        value={activeTheme.bgOpacity}
                        onChange={(e) => patchActiveTheme({ bgOpacity: Number(e.target.value) })}
                        className="w-full accent-fuchsia-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">模糊度 ({activeTheme.bgBlur}px)</label>
                      <input
                        type="range"
                        min={0}
                        max={16}
                        value={activeTheme.bgBlur}
                        onChange={(e) => patchActiveTheme({ bgBlur: Number(e.target.value) })}
                        className="w-full accent-fuchsia-500"
                      />
                    </div>
                  </div>
                </div>

                {characters.length > 0 && (
                  <div className="pt-2 border-t border-zinc-800/80 flex flex-wrap items-center gap-2">
                    <select
                      value={selectedCharForBg}
                      onChange={(e) => setSelectedCharForBg(e.target.value)}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-200"
                    >
                      <option value="">选择角色卡绑定专属壁纸...</option>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {activeTheme.characterBgMap?.[c.id] ? '（已设专属壁纸）' : ''}
                        </option>
                      ))}
                    </select>
                    {selectedCharForBg && (
                      <>
                        <label className="px-3 py-1.5 rounded-lg bg-fuchsia-600/25 border border-fuchsia-500/40 text-xs text-fuchsia-200 cursor-pointer">
                          上传该角色专属壁纸
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              e.target.files?.[0] && handleUploadWallpaper(e.target.files[0], selectedCharForBg)
                            }
                          />
                        </label>
                        {activeTheme.characterBgMap?.[selectedCharForBg] && (
                          <button
                            onClick={() => {
                              const nextMap = { ...(activeTheme.characterBgMap || {}) };
                              delete nextMap[selectedCharForBg];
                              patchActiveTheme({ characterBgMap: nextMap });
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-300"
                          >
                            取消专属壁纸
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            </div>
          </div>
        )}

        {tab === 'css' && (
          <div className="max-w-4xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5">
                  <button
                    onClick={() => setCssTarget('desktop')}
                    className={`px-3 py-1 rounded-md text-xs transition ${
                      cssTarget === 'desktop'
                        ? 'bg-indigo-600 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    🖥️ 横版（桌面端）CSS
                  </button>
                  <button
                    onClick={() => setCssTarget('mobile')}
                    className={`px-3 py-1 rounded-md text-xs transition ${
                      cssTarget === 'mobile'
                        ? 'bg-fuchsia-600 text-white font-medium'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    📱 竖版（移动端）CSS
                  </button>
                </div>
                <span className="text-[11px] text-zinc-500">
                  当前屏幕：{isMobileLayout ? '📱 竖版（导入将自动绑定竖版）' : '🖥️ 横版（导入将自动绑定横版）'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleExportTheme}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200"
                >
                  <Download className="w-3.5 h-3.5" /> 导出主题包 (.json)
                </button>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" /> 导入 .css / 主题包
                  <input
                    type="file"
                    accept=".json,.css"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handleImportTheme(e.target.files[0])}
                  />
                </label>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-zinc-900/70 border border-zinc-800 text-[11px] text-zinc-400 flex flex-wrap gap-x-4 gap-y-1 font-mono">
              <span>常用选择器（横/竖版 CSS 互相隔离生效）：</span>
              <span className="text-indigo-300">.aether-chat-area</span>
              <span className="text-indigo-300">.aether-chat-stream</span>
              <span className="text-indigo-300">.aether-msg-ai</span>
              <span className="text-indigo-300">.aether-msg-user</span>
              <span className="text-indigo-300">.aether-composer</span>
            </div>

            <textarea
              value={
                cssTarget === 'mobile'
                  ? activeTheme.mobileCustomCss ?? ''
                  : activeTheme.desktopCustomCss ?? activeTheme.customCss ?? ''
              }
              onChange={(e) =>
                cssTarget === 'mobile'
                  ? patchActiveTheme({ mobileCustomCss: e.target.value })
                  : patchActiveTheme({ desktopCustomCss: e.target.value, customCss: e.target.value })
              }
              rows={16}
              placeholder={
                cssTarget === 'mobile'
                  ? `/* 仅在竖版（移动端）生效的自定义 CSS */\n.aether-msg-ai {\n  padding: 12px 14px;\n}`
                  : `/* 仅在横版（桌面端）生效的自定义 CSS */\n.aether-msg-ai {\n  border-radius: 16px;\n  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.25);\n}`
              }
              className="w-full p-4 rounded-xl bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-200 focus:outline-none focus:border-indigo-500 leading-relaxed"
            />
          </div>
        )}

        {tab === 'transport' && transportCfg && (
          <div className="max-w-3xl mx-auto space-y-4">
            <div className="p-4 rounded-xl bg-zinc-900/60 border border-zinc-800 space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">开放发包管线细项配置</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  控制对话顶部切换到「压平重组」或「工具封装」通道时的底层协议行为（默认「标准直连」不受影响）。
                </p>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transportCfg.mergeConsecutiveRoles}
                  onChange={(e) => setTransportCfg({ ...transportCfg, mergeConsecutiveRoles: e.target.checked })}
                  className="mt-0.5 accent-indigo-500"
                />
                <span>
                  <strong>压平模式：合并相邻同角色消息</strong>
                  <span className="block text-zinc-400 text-[11px]">
                    将连续的多条 system / user 消息合并，适配严格要求 user/assistant 交替的模型接口。
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transportCfg.stripClewdDirectives}
                  onChange={(e) => setTransportCfg({ ...transportCfg, stripClewdDirectives: e.target.checked })}
                  className="mt-0.5 accent-indigo-500"
                />
                <span>
                  <strong>压平模式：自动清洗 SPreset / clewd 内联指令标签</strong>
                  <span className="block text-zinc-400 text-[11px]">
                    自动剥离 &lt;regex order=N&gt; 与 &lt;|no-trans|&gt; 等社区预设内部标记，避免裸露给模型。
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-xs text-zinc-300 mb-1">压平合并分隔符</label>
                <input
                  value={transportCfg.squashSeparator}
                  onChange={(e) => setTransportCfg({ ...transportCfg, squashSeparator: e.target.value })}
                  placeholder="默认双换行 \n\n，也可填 <|sep|>"
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-200"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={transportCfg.toolBufferForceChoice}
                  onChange={(e) => setTransportCfg({ ...transportCfg, toolBufferForceChoice: e.target.checked })}
                  className="mt-0.5 accent-amber-500"
                />
                <span>
                  <strong>工具封装模式：优先强制 tool_choice（失败自动降级 auto）</strong>
                  <span className="block text-zinc-400 text-[11px]">
                    关闭此项后直接以 tool_choice: "auto" 发包，适合已知不支持强制 tool_choice 的中转渠道（省去一次 400 重试）。
                  </span>
                </span>
              </label>

              <div>
                <label className="block text-xs text-zinc-300 mb-1">全局附加请求体 JSON（可选，作用于 OpenAI 兼容端点）</label>
                <textarea
                  value={transportCfg.extraRequestJson}
                  onChange={(e) => setTransportCfg({ ...transportCfg, extraRequestJson: e.target.value })}
                  rows={5}
                  placeholder='例如: { "seed": 42 }'
                  className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-200"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
