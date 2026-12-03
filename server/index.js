import express from 'express';
import cors from 'cors';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { createServer } from 'http';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const httpServer = createServer(app);
const wss = new WebSocketServer({ server: httpServer });

// ── CORS: allow all origins (local use only) ───────────────────────────────
app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));
app.options('*', cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// ── Ollama health state ────────────────────────────────────────────────────
let ollamaHealthy = false;
let ollamaBaseUrl = 'http://localhost:11434';

const checkOllamaHealth = async (base = ollamaBaseUrl) => {
  try {
    const ctrl = new AbortController();
    const timeout = setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch(`${base}/api/tags`, { signal: ctrl.signal });
    clearTimeout(timeout);
    ollamaHealthy = r.ok;
    return r.ok;
  } catch {
    ollamaHealthy = false;
    return false;
  }
};

// Poll Ollama every 10 seconds for stable reconnection
setInterval(() => checkOllamaHealth(), 10000);
checkOllamaHealth(); // initial check on startup

// ── WebSocket: Terminal & Code Runner ─────────────────────────────────────
wss.on('connection', (ws) => {
  let proc = null;

  const safeSend = (data) => {
    if (ws.readyState === ws.OPEN) {
      try { ws.send(JSON.stringify(data)); } catch {}
    }
  };

  ws.on('message', (raw) => {
    try {
      const { type, code, lang, command, cwd } = JSON.parse(raw.toString());

      if (type === 'run_code') {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wildgpt-'));
        let filename, runCmd;

        if (lang === 'python' || lang === 'py') {
          filename = path.join(tmpDir, 'main.py');
          fs.writeFileSync(filename, code);
          runCmd = `python3 "${filename}"`;
        } else if (lang === 'javascript' || lang === 'js') {
          filename = path.join(tmpDir, 'main.js');
          fs.writeFileSync(filename, code);
          runCmd = `node "${filename}"`;
        } else if (lang === 'bash' || lang === 'sh') {
          filename = path.join(tmpDir, 'main.sh');
          fs.writeFileSync(filename, code);
          runCmd = `bash "${filename}"`;
        } else {
          safeSend({ type: 'stderr', data: 'Unsupported language: ' + lang });
          safeSend({ type: 'exit', code: 1 });
          return;
        }

        safeSend({ type: 'start' });
        proc = spawn('sh', ['-c', runCmd], { cwd: tmpDir });

        proc.stdout.on('data', d => safeSend({ type: 'stdout', data: d.toString() }));
        proc.stderr.on('data', d => safeSend({ type: 'stderr', data: d.toString() }));
        proc.on('close', code => {
          safeSend({ type: 'exit', code });
          proc = null;
          try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
        });
        proc.on('error', (err) => {
          safeSend({ type: 'stderr', data: `Process error: ${err.message}` });
          safeSend({ type: 'exit', code: 1 });
          proc = null;
        });

      } else if (type === 'kill') {
        if (proc) { proc.kill('SIGTERM'); proc = null; }
      }
    } catch (e) {
      safeSend({ type: 'stderr', data: `Parse error: ${e.message}` });
    }
  });

  ws.on('close', () => { if (proc) { try { proc.kill(); } catch {} proc = null; } });
  ws.on('error', () => { if (proc) { try { proc.kill(); } catch {} proc = null; } });
});

// ── Chat API: proxies to Ollama ────────────────────────────────────────────
const LEGACY_MODEL_ALIASES = {
  'lexi': 'godmoded/llama3-lexi-uncensored',
  'Llama3 Lexi (Ollama)': 'godmoded/llama3-lexi-uncensored',
  'Llama 2 (Ollama)': 'llama2',
  'Mistral (Ollama)': 'mistral',
};

const resolveOllamaModel = (model) => {
  const trimmed = typeof model === 'string' ? model.trim() : '';
  if (!trimmed) return 'godmoded/llama3-lexi-uncensored';
  return LEGACY_MODEL_ALIASES[trimmed] || trimmed;
};

const fetchInstalledModels = async (base) => {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 3000);
    const r = await fetch(`${base}/api/tags`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) return [];
    const data = await r.json();
    return (data.models || []).map((m) => m.name).filter(Boolean);
  } catch {
    return [];
  }
};

app.post('/api/chat', async (req, res) => {
  const { messages, model, temperature, numCtx, stream, ollamaUrl } = req.body;
  const base = ollamaUrl || ollamaBaseUrl;
  const requestedModel = resolveOllamaModel(model);

  // Update cached base URL if provided
  if (ollamaUrl) ollamaBaseUrl = ollamaUrl;

  const ctrl = new AbortController();
  // Timeout: 3 minutes for large models
  const timeout = setTimeout(() => ctrl.abort(), 180000);

  try {
    const resp = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: requestedModel,
        messages,
        stream: stream !== false,
        options: {
          temperature: temperature ?? 0.7,
          num_ctx: numCtx ?? 8192,
        },
      }),
      signal: ctrl.signal,
    });

    clearTimeout(timeout);

    if (!resp.ok) {
      const errText = await resp.text();
      if (resp.status === 404) {
        const availableModels = await fetchInstalledModels(base);
        const code = availableModels.length === 0 ? 'NO_MODELS_INSTALLED' : 'MODEL_NOT_FOUND';
        const message = availableModels.length === 0
          ? `No Ollama models are installed yet. Pull "${requestedModel}" first (e.g. ollama pull ${requestedModel}).`
          : `Model "${requestedModel}" is not installed in Ollama. Installed models: ${availableModels.join(', ')}`;
        res.status(422).json({
          code,
          error: message,
          requestedModel,
          availableModels,
          details: errText,
        });
        return;
      }
      res.status(resp.status).json({ error: errText });
      return;
    }

    if (stream !== false) {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no'); // important for nginx proxies
      res.flushHeaders();

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let ndjsonBuffer = '';

      const cleanup = () => {
        try { reader.cancel(); } catch {}
        clearTimeout(timeout);
      };

      res.on('close', () => {
        if (!res.writableEnded) cleanup();
      });

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          if (ndjsonBuffer.trim()) {
            try {
              const json = JSON.parse(ndjsonBuffer);
              if (!res.writableEnded) res.write(`data: ${JSON.stringify(json)}\n\n`);
            } catch {}
          }
          if (!res.writableEnded) { res.write('data: [DONE]\n\n'); res.end(); }
          clearTimeout(timeout);
          break;
        }

        ndjsonBuffer += decoder.decode(value, { stream: true });
        const lines = ndjsonBuffer.split('\n');
        ndjsonBuffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const json = JSON.parse(line);
            if (!res.writableEnded) res.write(`data: ${JSON.stringify(json)}\n\n`);
            if (json.done) {
              if (!res.writableEnded) res.end();
              cleanup();
              return;
            }
          } catch {}
        }
      }
    } else {
      clearTimeout(timeout);
      res.json(await resp.json());
    }
  } catch (e) {
    clearTimeout(timeout);
    if (e.name === 'AbortError') {
      res.status(408).json({ error: 'Request timeout — model may be loading, try again' });
    } else if (e.cause?.code === 'ECONNREFUSED' || e.message?.includes('fetch failed')) {
      res.status(503).json({
        code: 'OLLAMA_UNREACHABLE',
        error: `Cannot reach Ollama at ${base}. Make sure Ollama is running (ollama serve).`,
      });
    } else {
      res.status(500).json({ error: e.message });
    }
  }
});

// ── Ollama Status ──────────────────────────────────────────────────────────
app.get('/api/ollama/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const base = req.query.url || ollamaBaseUrl;
  const connected = await checkOllamaHealth(base);
  res.json({ connected, url: base });
});

// ── Ollama Models ──────────────────────────────────────────────────────────
app.get('/api/ollama/models', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const base = req.query.url || ollamaBaseUrl;
  try {
    const ctrl = new AbortController();
    setTimeout(() => ctrl.abort(), 5000);
    const r = await fetch(`${base}/api/tags`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`Ollama returned ${r.status}`);
    const data = await r.json();
    res.json(data);
  } catch (e) {
    res.status(503).json({ error: `Cannot reach Ollama at ${base}: ${e.message}` });
  }
});

// ── Ollama Pull Model ──────────────────────────────────────────────────────
app.post('/api/ollama/pull', async (req, res) => {
  const { model, ollamaUrl } = req.body;
  const base = ollamaUrl || ollamaBaseUrl;
  if (!model) { res.status(400).json({ error: 'model required' }); return; }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  try {
    const resp = await fetch(`${base}/api/pull`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: model, stream: true }),
    });
    if (!resp.ok || !resp.body) {
      const errText = await resp.text().catch(() => `Ollama returned ${resp.status}`);
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify({ error: errText })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      }
      return;
    }
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let pullBuffer = '';
    res.on('close', () => {
      if (!res.writableEnded) { try { reader.cancel(); } catch {} }
    });
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        if (pullBuffer.trim() && !res.writableEnded) {
          try { res.write(`data: ${pullBuffer.trim()}\n\n`); } catch {}
        }
        if (!res.writableEnded) { res.write('data: [DONE]\n\n'); res.end(); }
        break;
      }
      pullBuffer += decoder.decode(value, { stream: true });
      const lines = pullBuffer.split('\n');
      pullBuffer = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try { if (!res.writableEnded) res.write(`data: ${line}\n\n`); } catch {}
      }
    }
  } catch (e) {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify({ error: e.message })}\n\n`);
      res.write('data: [DONE]\n\n');
      res.end();
    }
  }
});

// ── Serve React Frontend ───────────────────────────────────────────────────
const distPath = path.join(__dirname, '..', 'app', 'dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (_, res) => res.sendFile(path.join(distPath, 'index.html')));
} else {
  app.get('/', (_, res) => res.send(`
    <html><body style="background:#0a0a0a;color:#e94560;font-family:monospace;padding:40px">
    <h2>⚠ Frontend not built yet</h2>
    <p>Run: <code style="background:#111;padding:4px 8px">cd app && npm install && npm run build</code></p>
    </body></html>
  `));
}

// ── Graceful Shutdown ──────────────────────────────────────────────────────
const PORT = process.env.PORT || 3001;

const shutdown = (signal) => {
  console.log(`\n🛑 Received ${signal} — shutting down gracefully...`);
  wss.clients.forEach(ws => { try { ws.close(); } catch {} });
  httpServer.close(() => {
    console.log('✅ Server closed.');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000);
};

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('uncaughtException', (err) => {
  console.error('❌ Uncaught exception:', err.message);
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Try: kill $(lsof -t -i:${PORT})`);
    process.exit(1);
  }
});
process.on('unhandledRejection', (reason) => {
  console.error('⚠ Unhandled rejection:', reason);
});

// ── Start ──────────────────────────────────────────────────────────────────
httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`\n💬 wildGPT Server  →  http://localhost:${PORT}`);
  console.log(`📡 WebSocket       →  ws://localhost:${PORT}`);
  console.log(`📁 Serving dist    →  ${fs.existsSync(distPath) ? distPath : '⚠ not built yet (run install first)'}`);
  console.log(`✍️  Author          →  Shishir\n`);
});
