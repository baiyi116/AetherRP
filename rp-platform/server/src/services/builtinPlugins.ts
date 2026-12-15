import { v4 as uuidv4 } from 'uuid';
import { db } from '../db/database.js';
import type { PluginPermission, PluginSlot } from '../types/models.js';

interface BuiltinPluginSpec {
  manifestId: string;
  name: string;
  version: string;
  author: string;
  description: string;
  icon: string;
  enabled: boolean;
  slot: PluginSlot;
  permissions: PluginPermission[];
  htmlContent: string;
}

const DICE_ROLLER_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: system-ui, -apple-system, sans-serif; background: #121216; color: #e4e4e7; padding: 12px; font-size: 12px; }
  .title { font-weight: 600; color: #c4b5fd; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; }
  .grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-bottom: 8px; }
  button { background: #27272a; color: #f4f4f5; border: 1px solid #3f3f46; border-radius: 8px; padding: 6px 8px; font-size: 12px; cursor: pointer; transition: 0.15s; }
  button:hover { background: #4c1d95; border-color: #7c3aed; }
  .row { display: flex; gap: 6px; margin-bottom: 8px; }
  input { flex: 1; background: #18181b; border: 1px solid #3f3f46; color: #f4f4f5; border-radius: 8px; padding: 6px 8px; font-size: 12px; outline: none; }
  input:focus { border-color: #8b5cf6; }
  .result { background: #18181b; border: 1px solid #2e2e36; border-radius: 10px; padding: 10px; text-align: center; margin-bottom: 8px; }
  .num { font-size: 26px; font-weight: 700; color: #a78bfa; line-height: 1.2; }
  .detail { font-size: 11px; color: #a1a1aa; margin-top: 2px; }
  .actions { display: flex; gap: 6px; }
  .actions button { flex: 1; font-size: 11px; }
  .primary { background: #6d28d9; border-color: #7c3aed; }
</style>
</head>
<body>
  <div class="title"><span>🎲 跑团骰子与检定</span><span id="charTag" style="font-size:10px;color:#71717a"></span></div>
  <div class="grid">
    <button onclick="rollExpr('1d20')">1d20</button>
    <button onclick="rollExpr('1d100')">1d100</button>
    <button onclick="rollExpr('2d6')">2d6</button>
    <button onclick="rollExpr('1d6')">1d6</button>
    <button onclick="rollExpr('1d10')">1d10</button>
    <button onclick="rollExpr('1d4')">1d4</button>
  </div>
  <div class="row">
    <input id="customExpr" value="1d20+3" placeholder="如 2d6+2" />
    <button onclick="rollExpr(document.getElementById('customExpr').value)">投掷</button>
  </div>
  <div class="result">
    <div class="num" id="resNum">--</div>
    <div class="detail" id="resDetail">点击上方按钮投掷骰子</div>
  </div>
  <div class="actions">
    <button onclick="inject(false)">填入输入框</button>
    <button class="primary" onclick="inject(true)">直接发送到对话</button>
  </div>
<script>
  let lastText = '';
  function refreshCtx() {
    const ctx = window.AetherSDK ? window.AetherSDK.getContext() : {};
    document.getElementById('charTag').textContent = ctx.characterName ? ('@' + ctx.characterName) : '';
  }
  refreshCtx();
  window.AetherSDK && window.AetherSDK.on('chat_updated', refreshCtx);

  function rollExpr(expr) {
    const m = String(expr || '').trim().match(/^(\\d+)d(\\d+)([+-]\\d+)?$/i);
    if (!m) {
      document.getElementById('resDetail').textContent = '格式错误，示例：1d20 或 2d6+3';
      return;
    }
    const count = Math.min(20, Math.max(1, parseInt(m[1], 10)));
    const sides = Math.min(1000, Math.max(2, parseInt(m[2], 10)));
    const mod = m[3] ? parseInt(m[3], 10) : 0;
    const rolls = [];
    for (let i = 0; i < count; i++) rolls.push(Math.floor(Math.random() * sides) + 1);
    const total = rolls.reduce((a, b) => a + b, 0) + mod;
    document.getElementById('resNum').textContent = total;
    const modStr = mod ? (mod > 0 ? '+' + mod : String(mod)) : '';
    const detail = count + 'd' + sides + modStr + ' = [' + rolls.join(', ') + ']' + modStr + ' → ' + total;
    document.getElementById('resDetail').textContent = detail;
    lastText = '【检定投骰】' + detail;
  }

  function inject(sendNow) {
    if (!lastText) return window.AetherSDK?.showToast('请先投掷一次骰子');
    if (sendNow) window.AetherSDK?.sendMessage(lastText);
    else window.AetherSDK?.setInput(lastText);
  }
</script>
</body>
</html>`;

const STORY_NOTEPAD_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { height: 100%; font-family: system-ui, -apple-system, sans-serif; background: #09090b; color: #e4e4e7; font-size: 12px; }
  .wrap { display: flex; flex-direction: column; height: 100%; padding: 14px; gap: 10px; }
  .head { display: flex; justify-content: space-between; align-items: center; }
  .title { font-size: 13px; font-weight: 600; color: #e4e4e7; }
  .sub { font-size: 11px; color: #71717a; }
  textarea { flex: 1; width: 100%; resize: none; background: #18181b; border: 1px solid #27272a; border-radius: 10px; padding: 10px; color: #f4f4f5; font-size: 12px; line-height: 1.6; outline: none; }
  textarea:focus { border-color: #6366f1; }
  .bar { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  button { background: #27272a; color: #f4f4f5; border: 1px solid #3f3f46; border-radius: 8px; padding: 6px 10px; font-size: 11px; cursor: pointer; }
  button:hover { background: #3f3f46; }
  .primary { background: #4f46e5; border-color: #6366f1; }
  .primary:hover { background: #6366f1; }
</style>
</head>
<body>
  <div class="wrap">
    <div class="head">
      <div>
        <div class="title">📝 剧情灵感便签本</div>
        <div class="sub" id="chatLabel">按当前对话自动持久化保存</div>
      </div>
      <span id="saveState" class="sub">已同步</span>
    </div>
    <textarea id="note" placeholder="在这里随手记录你想埋下的伏笔、台词灵感或临时人设细节..."></textarea>
    <div class="bar">
      <button onclick="saveNote()">立即保存</button>
      <div style="display:flex;gap:6px">
        <button onclick="sendToInput()">填入输入框</button>
        <button class="primary" onclick="clearNote()">清空</button>
      </div>
    </div>
  </div>
<script>
  let timer = null;
  let currentKey = 'global_note';
  const ta = document.getElementById('note');
  const saveState = document.getElementById('saveState');

  function loadForChat() {
    const ctx = window.AetherSDK ? window.AetherSDK.getContext() : {};
    currentKey = ctx.chatId ? ('note_' + ctx.chatId) : 'global_note';
    document.getElementById('chatLabel').textContent = ctx.characterName
      ? ('当前角色：' + ctx.characterName + '（独立存储）')
      : '通用便签';
    const saved = window.AetherSDK ? window.AetherSDK.storage.get(currentKey) : '';
    ta.value = typeof saved === 'string' ? saved : '';
    saveState.textContent = '已同步';
  }

  function saveNote() {
    if (!window.AetherSDK) return;
    window.AetherSDK.storage.set(currentKey, ta.value);
    saveState.textContent = '已保存 ' + new Date().toLocaleTimeString();
  }

  ta.addEventListener('input', () => {
    saveState.textContent = '编辑中...';
    clearTimeout(timer);
    timer = setTimeout(saveNote, 500);
  });

  function sendToInput() {
    const sel = ta.value.substring(ta.selectionStart, ta.selectionEnd).trim() || ta.value.trim();
    if (!sel) return window.AetherSDK?.showToast('便签内容为空');
    window.AetherSDK?.setInput(sel);
    window.AetherSDK?.showToast('已填入对话输入框');
  }

  function clearNote() {
    ta.value = '';
    saveNote();
  }

  loadForChat();
  window.AetherSDK && window.AetherSDK.on('chat_updated', loadForChat);
</script>
</body>
</html>`;

const BUILTIN_PLUGINS: BuiltinPluginSpec[] = [
  {
    manifestId: 'builtin-dice-roller',
    name: '跑团骰子与检定器',
    version: '1.0.0',
    author: 'AetherRP Official',
    description: '桌面浮窗（桌面宠物风格）骰子检定小组件，支持 1d20/1d100/自定义掷骰并一键填入或发送到对话。',
    icon: '🎲',
    enabled: true,
    slot: 'floating_widget',
    permissions: ['read_chat', 'set_input', 'send_message'],
    htmlContent: DICE_ROLLER_HTML,
  },
  {
    manifestId: 'builtin-story-notepad',
    name: '剧情灵感便签本',
    version: '1.0.0',
    author: 'AetherRP Official',
    description: '挂载在对话右侧抽屉栏的持久化灵感便签，按对话独立保存，支持选中文字一键填入输入框。',
    icon: '📝',
    enabled: true,
    slot: 'side_tab',
    permissions: ['read_chat', 'set_input', 'storage'],
    htmlContent: STORY_NOTEPAD_HTML,
  },
];

export function seedBuiltinPlugins(): void {
  const now = new Date().toISOString();
  for (const p of BUILTIN_PLUGINS) {
    const existing = db
      .prepare('SELECT id FROM plugins WHERE manifest_id = ?')
      .get(p.manifestId) as { id: string } | undefined;
    if (!existing) {
      db.prepare(
        `INSERT INTO plugins (
          id, manifest_id, name, version, author, description, icon, enabled, slot,
          permissions, html_content, storage_data, is_builtin, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 1, ?, ?)`
      ).run(
        uuidv4(),
        p.manifestId,
        p.name,
        p.version,
        p.author,
        p.description,
        p.icon,
        p.enabled ? 1 : 0,
        p.slot,
        JSON.stringify(p.permissions),
        p.htmlContent,
        now,
        now
      );
    }
  }
}
