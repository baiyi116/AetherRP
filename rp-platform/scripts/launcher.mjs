import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const serverEntry = path.join(rootDir, 'server', 'dist', 'index.js');
const clientEntry = path.join(rootDir, 'client', 'dist', 'index.html');
const PORT = Number(process.env.PORT || 3001);
const URL = `http://localhost:${PORT}`;
const HEALTH_URL = `${URL}/api/health`;

console.log('\x1b[36m==========================================\x1b[0m');
console.log('\x1b[1m  AetherRP — 本地 RP 平台启动器\x1b[0m');
console.log('\x1b[36m==========================================\x1b[0m');

// Auto-build if production bundles are missing
if (!fs.existsSync(serverEntry) || !fs.existsSync(clientEntry)) {
  console.log('\x1b[33m[启动器] 检测到尚未编译前端/后端产物，正在自动执行首次构建...\x1b[0m');
  const build = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['run', 'build'], {
    cwd: rootDir,
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    console.error('\x1b[31m[启动器] 构建失败，请检查上方错误信息。\x1b[0m');
    process.exit(1);
  }
}

const child = spawn(process.execPath, ['--no-warnings', serverEntry], {
  cwd: path.join(rootDir, 'server'),
  env: { ...process.env, PORT: String(PORT) },
  stdio: 'inherit',
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log('\n\x1b[33m[启动器] 正在安全关闭 AetherRP...\x1b[0m');
  if (child && !child.killed) {
    try {
      child.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
  setTimeout(() => process.exit(0), 2500).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

child.on('exit', (code) => {
  if (!shuttingDown && code !== 0) {
    console.error(`\x1b[31m[启动器] 服务异常退出 (exit=${code})，按任意键关闭窗口...\x1b[0m`);
    process.stdin.setRawMode?.(true);
    process.stdin.resume();
    process.stdin.once('data', () => process.exit(code || 1));
    return;
  }
  process.exit(0);
});

function openBrowser(targetUrl) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', targetUrl], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [targetUrl], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'android' || process.env.TERMUX_VERSION) {
      const p = spawn('termux-open-url', [targetUrl], { detached: true, stdio: 'ignore' });
      p.on('error', () => {});
      p.unref();
    } else {
      const p = spawn('xdg-open', [targetUrl], { detached: true, stdio: 'ignore' });
      p.on('error', () => {});
      p.unref();
    }
  } catch {
    // ignore if no browser opener is available (e.g. headless Termux)
  }
}

// Poll /api/health with a clean terminal spinner before opening browser
const frames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
let frameIdx = 0;
const startTime = Date.now();
const MAX_WAIT_MS = 30000;

async function waitForHealth() {
  while (!shuttingDown && Date.now() - startTime < MAX_WAIT_MS) {
    process.stdout.write(`\r\x1b[36m${frames[frameIdx++ % frames.length]} 正在等待服务就绪 (${URL})...\x1b[0m`);
    try {
      const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(800) });
      if (res.ok) {
        process.stdout.write('\r' + ' '.repeat(60) + '\r');
        console.log(`\x1b[32m✅ AetherRP 服务已就绪！访问地址: ${URL}\x1b[0m`);
        console.log('\x1b[90m   提示：按 Ctrl+C 即可安全退出（无 Y/N 询问，无报错刷屏）\x1b[0m\n');
        openBrowser(URL);
        return;
      }
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  if (!shuttingDown) {
    process.stdout.write('\r' + ' '.repeat(60) + '\r');
    console.warn(`\x1b[33m[启动器] 等待超时，请手动访问 ${URL}\x1b[0m`);
  }
}

waitForHealth();
