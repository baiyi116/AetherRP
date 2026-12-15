import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { AVATARS_DIR } from './db/database.js';
import { configRouter } from './routes/config.js';
import { charactersRouter } from './routes/characters.js';
import { personasRouter } from './routes/personas.js';
import { lorebooksRouter } from './routes/lorebooks.js';
import { presetsRouter } from './routes/presets.js';
import { regexRouter } from './routes/regex.js';
import { chatsRouter } from './routes/chats.js';
import { memoryRouter } from './routes/memory.js';
import { statusRouter } from './routes/status.js';
import { directorRouter } from './routes/director.js';
import { scriptsRouter } from './routes/scripts.js';
import { pluginsRouter } from './routes/plugins.js';
import { agentRouter } from './routes/agent.js';
import { logsRouter } from './routes/logs.js';
import { logRuntime } from './services/runtimeLogger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '25mb' }));
app.use('/avatars', express.static(AVATARS_DIR));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'AetherRP', phase: 1 });
});

app.use('/api/config', configRouter);
app.use('/api/characters', charactersRouter);
app.use('/api/personas', personasRouter);
app.use('/api/lorebooks', lorebooksRouter);
app.use('/api/presets', presetsRouter);
app.use('/api/regex', regexRouter);
app.use('/api/chats', chatsRouter);
app.use('/api/memory', memoryRouter);
app.use('/api/status', statusRouter);
app.use('/api/director', directorRouter);
app.use('/api/scripts', scriptsRouter);
app.use('/api/plugins', pluginsRouter);
app.use('/api/agent', agentRouter);
app.use('/api/logs', logsRouter);

// Serve built frontend in production
const clientDist = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

const server = app.listen(PORT, () => {
  logRuntime({
    category: 'system',
    title: 'AetherRP 服务已启动',
    summary: `监听地址 http://localhost:${PORT}`,
  });
});

let shuttingDown = false;
function gracefulShutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n[AetherRP] 收到退出信号 (${signal})，正在安全关闭服务...`);
  server.close(() => {
    console.log('[AetherRP] 服务已安全退出。');
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', () => gracefulShutdown('SIGINT'));
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
