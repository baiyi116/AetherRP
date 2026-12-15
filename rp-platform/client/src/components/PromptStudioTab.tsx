import React, { useEffect, useRef, useState } from 'react';
import { Sparkles, RotateCcw, Save, Download, Upload, CheckCircle2 } from 'lucide-react';
import type { BuiltinPromptItem } from '../types';
import { api } from '../api';

const CATEGORY_LABELS: Record<BuiltinPromptItem['category'], string> = {
  director: '导演 / 大纲 / 裁判 / 帮答 / 联网',
  memory: '双轨记忆与防全知',
  status: '开放状态中心',
  lorebook: '世界书目录与 AI 策展',
};

export const PromptStudioTab: React.FC = () => {
  const [items, setItems] = useState<BuiltinPromptItem[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [draftText, setDraftText] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const flash = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const load = async (keepKey?: string) => {
    const res = await api.listBuiltinPrompts();
    setItems(res.prompts);
    const target = res.prompts.find((p) => p.key === (keepKey || selectedKey)) || res.prompts[0];
    if (target) {
      setSelectedKey(target.key);
      setDraftText(target.customPrompt || target.defaultPrompt);
    }
  };

  useEffect(() => {
    load().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const active = items.find((p) => p.key === selectedKey) || null;

  const selectItem = (item: BuiltinPromptItem) => {
    setSelectedKey(item.key);
    setDraftText(item.customPrompt || item.defaultPrompt);
  };

  const handleSave = async () => {
    if (!active) return;
    setSaving(true);
    try {
      const value = draftText.trim() === active.defaultPrompt.trim() ? '' : draftText;
      const res = await api.saveBuiltinPrompts({ [active.key]: value });
      setItems(res.prompts);
      flash(value ? `已保存「${active.name}」的自定义提示词` : `内容与默认一致，已使用默认提示词`);
    } catch (e: any) {
      flash(`保存失败：${e.message}`);
    } finally {
      setSaving(false);
    }
  };

  const handleResetOne = async () => {
    if (!active) return;
    const res = await api.resetBuiltinPrompts(active.key);
    setItems(res.prompts);
    const updated = res.prompts.find((p) => p.key === active.key);
    if (updated) setDraftText(updated.defaultPrompt);
    flash(`已将「${active.name}」恢复为默认提示词`);
  };

  const handleResetAll = async () => {
    if (!window.confirm('确定将所有 11 项内置 AI 提示词全部恢复为平台默认吗？')) return;
    const res = await api.resetBuiltinPrompts();
    setItems(res.prompts);
    const updated = res.prompts.find((p) => p.key === selectedKey) || res.prompts[0];
    if (updated) setDraftText(updated.defaultPrompt);
    flash('已将全部内置 AI 提示词恢复默认');
  };

  const handleImportPack = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const overrides = parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : parsed;
      const res = await api.importBuiltinPrompts(overrides);
      setItems(res.prompts);
      const cur = res.prompts.find((p) => p.key === selectedKey) || res.prompts[0];
      if (cur) setDraftText(cur.customPrompt || cur.defaultPrompt);
      flash('已成功导入自定义提示词包');
    } catch (err: any) {
      flash(`导入失败：${err.message}`);
    } finally {
      e.target.value = '';
    }
  };

  const customizedCount = items.filter((i) => i.isCustomized).length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            内置 AI 系统提示词工坊（已自定义 {customizedCount} / {items.length}）
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            平台所有后台与导演 AI 的系统提示词均可在此自由微调，支持随时一键恢复默认或导入导出提示词包。
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <a
            href={api.getPromptsExportUrl()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
          >
            <Download className="w-3.5 h-3.5" />
            导出提示词包
          </a>
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-200 border border-zinc-700"
          >
            <Upload className="w-3.5 h-3.5" />
            导入提示词包
          </button>
          <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportPack} />
          <button
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 hover:bg-rose-950/50 text-xs text-zinc-300 hover:text-rose-200 border border-zinc-700"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            全部恢复默认
          </button>
        </div>
      </div>

      {notice && (
        <div className="text-xs text-emerald-300 bg-emerald-950/40 border border-emerald-700/50 rounded-lg px-3 py-1.5 flex items-center gap-1.5">
          <CheckCircle2 className="w-3.5 h-3.5" />
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
          {items.map((item) => {
            const selected = item.key === selectedKey;
            return (
              <div
                key={item.key}
                onClick={() => selectItem(item)}
                className={`p-2.5 rounded-xl border cursor-pointer transition ${
                  selected
                    ? 'bg-indigo-600/20 border-indigo-500/50 text-zinc-100'
                    : 'bg-zinc-900/50 border-zinc-800 hover:border-zinc-700 text-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium truncate">{item.name}</span>
                  {item.isCustomized && (
                    <span className="shrink-0 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                      已自定义
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-zinc-500 mt-0.5 truncate">
                  {CATEGORY_LABELS[item.category]}
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Editor */}
        <div className="lg:col-span-8 bg-zinc-900/60 border border-zinc-800 rounded-2xl p-4 space-y-3">
          {active && (
            <>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <div className="text-sm font-semibold text-zinc-100">{active.name}</div>
                  <div className="text-xs text-zinc-400 mt-0.5">{active.description}</div>
                  {active.placeholders.length > 0 && (
                    <div className="text-[11px] text-amber-300/90 mt-1">
                      支持占位符：{active.placeholders.join('、')}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleResetOne}
                    disabled={!active.isCustomized}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-300 disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    恢复默认
                  </button>
                  <button
                    onClick={handleSave}
                    disabled={saving}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs text-white font-medium disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? '保存中...' : '保存修改'}
                  </button>
                </div>
              </div>

              <textarea
                rows={16}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                spellCheck={false}
                className="w-full px-3 py-2.5 rounded-xl bg-zinc-950 border border-zinc-800 font-mono text-xs text-zinc-100 leading-relaxed focus:outline-none focus:border-indigo-500"
              />
              <div className="text-[11px] text-zinc-500">
                提示：修改含 JSON 格式要求的系统提示词时，请保留原有 JSON 字段名，以免影响后台自动解析。
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
