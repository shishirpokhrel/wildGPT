#!/usr/bin/env node
/**
 * wildGPT CLI (wildgpt / wildgpt-cli)
 * Local Ollama AI chat & codebase-aware coding assistant — by Shishir
 */

import fs from 'fs';
import path from 'path';
import os from 'os';
import readline from 'readline';
import { execSync, spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const VERSION = '1.1.0';
const CONFIG_DIR = path.join(os.homedir(), '.wildgpt');
const CONFIG_PATH = path.join(CONFIG_DIR, 'config.json');

const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
]);

const IGNORE_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.DS_Store',
]);

const DEFAULT_CONFIG = {
  ollamaUrl: process.env.WILDGPT_OLLAMA_URL || 'http://localhost:11434',
  model: process.env.WILDGPT_MODEL || '',
  temperature: 0.4,
  numCtx: 8192,
  systemPrompt:
    'You are wildGPT, a concise, accurate local AI coding assistant built by Shishir.',
};

// ── ANSI Colors (respects NO_COLOR) ───────────────────────────────────────────
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = {
  reset: useColor ? '\x1b[0m' : '',
  bold: useColor ? '\x1b[1m' : '',
  dim: useColor ? '\x1b[2m' : '',
  red: useColor ? '\x1b[31m' : '',
  green: useColor ? '\x1b[32m' : '',
  yellow: useColor ? '\x1b[33m' : '',
  cyan: useColor ? '\x1b[36m' : '',
};

// ── Config Helpers ────────────────────────────────────────────────────────────
function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return { ...DEFAULT_CONFIG, ...parsed };
    }
  } catch {}
  return { ...DEFAULT_CONFIG };
}

function saveConfig(cfg) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', 'utf8');
}

// ── Workspace Inspection & Tools ──────────────────────────────────────────────
function walkWorkspace(rootDir, maxFiles = 80) {
  const results = [];
  const queue = [''];

  while (queue.length > 0 && results.length < maxFiles) {
    const relDir = queue.shift();
    const absDir = path.join(rootDir, relDir);
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (results.length >= maxFiles) break;
      const relPath = relDir ? path.posix.join(relDir, entry.name) : entry.name;
      if (entry.isDirectory()) {
        if (IGNORE_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
        queue.push(relPath);
      } else if (entry.isFile()) {
        if (IGNORE_FILES.has(entry.name)) continue;
        results.push(relPath);
      }
    }
  }
  return results;
}

function buildWorkspaceSummary(cwd) {
  const files = walkWorkspace(cwd, 80);
  if (files.length === 0) return '';

  let readmeHead = '';
  const readmePath = path.join(cwd, 'README.md');
  if (fs.existsSync(readmePath)) {
    try {
      readmeHead = fs
        .readFileSync(readmePath, 'utf8')
        .split('\n')
        .slice(0, 18)
        .join('\n')
        .trim();
    } catch {}
  }

  let pkgInfo = '';
  const pkgPath = path.join(cwd, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      pkgInfo = `package.json: name=${pkg.name || 'unknown'}, desc=${pkg.description || ''}`;
    } catch {}
  }

  return [
    `Current working directory: ${cwd}`,
    pkgInfo,
    `Project files (${files.length}):\n${files.map((f) => `- ${f}`).join('\n')}`,
    readmeHead ? `README.md excerpt:\n${readmeHead}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function resolveSafePath(cwd, targetPath) {
  const resolved = path.resolve(cwd, targetPath);
  const rel = path.relative(cwd, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path "${targetPath}" is outside workspace "${cwd}".`);
  }
  return { resolved, rel: rel || '.' };
}

function toolListFiles(cwd, dir = '.') {
  const { resolved } = resolveSafePath(cwd, dir);
  if (!fs.existsSync(resolved)) return `Directory not found: ${dir}`;
  const files = walkWorkspace(resolved, 80);
  return files.length ? files.join('\n') : '(empty directory)';
}

function toolReadFile(cwd, targetPath, startLine = 1, endLine = 150) {
  const { resolved, rel } = resolveSafePath(cwd, targetPath);
  if (!fs.existsSync(resolved)) return `File not found: ${targetPath}`;
  const stat = fs.statSync(resolved);
  if (stat.isDirectory()) return `"${targetPath}" is a directory.`;
  const raw = fs.readFileSync(resolved, 'utf8');
  const allLines = raw.split('\n');
  const start = Math.max(1, Number(startLine) || 1);
  const end = Math.min(allLines.length, Number(endLine) || start + 149);
  const slice = allLines
    .slice(start - 1, end)
    .map((line, i) => `${start + i}: ${line}`)
    .join('\n');
  const truncated = slice.length > 6000 ? slice.slice(0, 6000) + '\n... [truncated]' : slice;
  return `File: ${rel} (lines ${start}-${end} of ${allLines.length})\n${truncated}`;
}

function toolSearchCode(cwd, query) {
  if (!query || !String(query).trim()) return 'Query is required.';
  const q = String(query).toLowerCase();
  const files = walkWorkspace(cwd, 150);
  const hits = [];
  for (const rel of files) {
    if (hits.length >= 25) break;
    const abs = path.join(cwd, rel);
    try {
      const stat = fs.statSync(abs);
      if (stat.size > 200 * 1024) continue;
      const lines = fs.readFileSync(abs, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(q)) {
          hits.push(`${rel}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
          if (hits.length >= 25) break;
        }
      }
    } catch {}
  }
  return hits.length ? hits.join('\n') : `No matches found for "${query}".`;
}

function buildAgentSystemPrompt(basePrompt, workspaceSummary, enableTools) {
  const parts = [basePrompt];
  if (workspaceSummary) {
    parts.push(`WORKSPACE CONTEXT:\n${workspaceSummary}`);
  }
  parts.push(
    'STRICT RULES:\n- Answer strictly using facts from WORKSPACE CONTEXT, attached files, or tool outputs.\n- NEVER invent, guess, or write fictional code claiming it is from a workspace file.\n- When quoting code from a file, quote only lines you actually saw in the attached file or tool output.'
  );
  if (enableTools) {
    parts.push(
      `TOOLS:
If you need to read another file or search code, respond ONLY with:
<tool>{"name":"read_file","args":{"path":"relative/path","startLine":1,"endLine":120}}</tool>
<tool>{"name":"search_code","args":{"query":"text"}}</tool>`
    );
  }
  return parts.join('\n\n');
}

function autoAttachProjectFiles(prompt, cwd, skipPaths = new Set()) {
  const files = walkWorkspace(cwd, 100);
  if (!files.length) return { contextText: '', attached: [] };

  const lowerPrompt = prompt.toLowerCase();
  const chosen = [];

  // 1. Match explicit paths or unique basenames mentioned in prompt
  for (const rel of files) {
    if (skipPaths.has(rel)) continue;
    const base = path.basename(rel).toLowerCase();
    if (lowerPrompt.includes(rel.toLowerCase()) || (base.length > 4 && lowerPrompt.includes(base))) {
      chosen.push(rel);
      if (chosen.length >= 3) break;
    }
  }

  // 2. If user asks about the codebase/project generally, attach core source files
  if (
    chosen.length === 0 &&
    /\b(code|codebase|project|repo|wildgpt|app|server|cli|structure|architecture|endpoint|how\s+does|explain|what\s+does)\b/i.test(
      prompt
    )
  ) {
    const preferredOrder = [
      'server/index.js',
      'cli/bin/wildgpt.js',
      'app/src/App.tsx',
      'src/index.ts',
      'src/index.js',
      'src/App.tsx',
      'main.py',
      'app.py',
    ];
    for (const p of preferredOrder) {
      if (files.includes(p) && !skipPaths.has(p)) {
        chosen.push(p);
        if (chosen.length >= 3) break;
      }
    }
    if (chosen.length === 0) {
      for (const rel of files) {
        if (/\.(js|ts|tsx|jsx|py|go|rs|sh)$/i.test(rel) && !skipPaths.has(rel)) {
          chosen.push(rel);
          if (chosen.length >= 3) break;
        }
      }
    }
  }

  if (chosen.length === 0) return { contextText: '', attached: [] };

  let totalChars = 0;
  const maxTotalChars = 7500;
  const chunks = [];
  const attached = [];

  for (const rel of chosen) {
    if (totalChars >= maxTotalChars) break;
    const excerpt = toolReadFile(cwd, rel, 1, 90);
    const budget = maxTotalChars - totalChars;
    const clipped = excerpt.length > budget ? excerpt.slice(0, budget) + '\n... [truncated]' : excerpt;
    chunks.push(clipped);
    totalChars += clipped.length;
    attached.push(rel);
  }

  return {
    contextText: chunks.length ? `\n\n--- Auto-loaded workspace files ---\n${chunks.join('\n\n')}` : '',
    attached,
  };
}

function parseToolCall(text) {
  const trimmed = text.trim();
  const match = trimmed.match(/<tool>\s*([\s\S]*?)\s*<\/tool>/i);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (parsed && typeof parsed.name === 'string') {
      return { name: parsed.name, args: parsed.args && typeof parsed.args === 'object' ? parsed.args : parsed };
    }
  } catch {}
  return null;
}

// ── Ollama HTTP Helpers ───────────────────────────────────────────────────────
async function fetchModels(baseUrl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/tags`, {
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
    const data = await res.json();
    return Array.isArray(data.models) ? data.models : [];
  } finally {
    clearTimeout(timer);
  }
}

async function resolveActiveModel(baseUrl, preferredModel) {
  let installed = [];
  try {
    installed = await fetchModels(baseUrl);
  } catch (err) {
    throw new Error(
      `Cannot reach Ollama at ${baseUrl}. Make sure Ollama is running (ollama serve). (${err.message})`
    );
  }

  if (installed.length === 0) {
    const target = preferredModel || 'godmoded/llama3-lexi-uncensored';
    throw new Error(`No Ollama models installed. Pull one first: wildgpt pull ${target}`);
  }

  if (preferredModel) {
    const exact = installed.find((m) => m.name === preferredModel);
    if (exact) return { model: exact.name, installed };
    const prefixMatch = installed.find(
      (m) =>
        m.name.startsWith(`${preferredModel}:`) ||
        m.name.toLowerCase().includes(preferredModel.toLowerCase())
    );
    if (prefixMatch) return { model: prefixMatch.name, installed };
    throw new Error(
      `Model "${preferredModel}" is not installed. Installed models: ${installed
        .map((m) => m.name)
        .join(', ')}`
    );
  }

  return { model: installed[0].name, installed };
}

async function streamChat({ baseUrl, model, messages, temperature, numCtx = 8192, stream = true, onToken }) {
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream,
      options: { temperature, num_ctx: numCtx },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(`Ollama error (${res.status}): ${errText}`);
  }

  if (!stream) {
    const data = await res.json();
    return data.message?.content || '';
  }

  if (!res.body) throw new Error('Empty response body from Ollama');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const json = JSON.parse(line);
        if (json.error) throw new Error(json.error);
        const delta = json.message?.content || json.response || '';
        if (delta) {
          full += delta;
          if (onToken) onToken(delta);
        }
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
  }

  if (buffer.trim()) {
    try {
      const json = JSON.parse(buffer);
      const delta = json.message?.content || json.response || '';
      if (delta) {
        full += delta;
        if (onToken) onToken(delta);
      }
    } catch {}
  }

  return full;
}

/**
 * Runs chat with an optional multi-step read/search tool loop.
 * Buffers the opening tokens briefly so <tool> calls aren't printed raw to stdout.
 */
async function runAgentTurn({ baseUrl, model, messages, temperature, numCtx, cwd, enableTools, stream = true, onText }) {
  const convo = [...messages];
  const maxToolSteps = enableTools ? 4 : 0;

  for (let step = 0; step <= maxToolSteps; step++) {
    let decidedMode = null; // 'tool' | 'text'
    let pending = '';

    const full = await streamChat({
      baseUrl,
      model,
      messages: convo,
      temperature,
      numCtx,
      stream,
      onToken: (tok) => {
        if (!stream || !onText) return;
        if (!enableTools || decidedMode === 'text') {
          onText(tok);
          return;
        }
        if (decidedMode === 'tool') return;

        pending += tok;
        const lead = pending.trimStart();
        if (lead.startsWith('<tool')) {
          decidedMode = 'tool';
        } else if (lead.length >= 8 && !'<tool>'.startsWith(lead.slice(0, 6).toLowerCase())) {
          decidedMode = 'text';
          onText(pending);
          pending = '';
        }
      },
    });

    const toolCall = enableTools ? parseToolCall(full) : null;
    if (toolCall && step < maxToolSteps) {
      let toolResult = '';
      const args = toolCall.args || {};
      if (toolCall.name === 'read_file') {
        const p = args.path || args.file || '';
        console.log(`${c.dim}⚙ read_file(${p})${c.reset}`);
        toolResult = toolReadFile(cwd, p, args.startLine, args.endLine);
      } else if (toolCall.name === 'list_files') {
        const d = args.dir || '.';
        console.log(`${c.dim}⚙ list_files(${d})${c.reset}`);
        toolResult = toolListFiles(cwd, d);
      } else if (toolCall.name === 'search_code') {
        const q = args.query || '';
        console.log(`${c.dim}⚙ search_code(${q})${c.reset}`);
        toolResult = toolSearchCode(cwd, q);
      } else {
        toolResult = `Unknown tool "${toolCall.name}". Available: read_file, list_files, search_code.`;
      }

      convo.push({ role: 'assistant', content: full });
      convo.push({
        role: 'user',
        content: `Tool output (${toolCall.name}):\n${toolResult}\n\nNow answer the user's request based on this real output (or call one more tool if needed).`,
      });
      continue;
    }

    if (stream && onText && decidedMode === null && pending) {
      onText(pending);
    }
    return full;
  }

  return '';
}

async function pullModel(baseUrl, modelName) {
  console.log(`${c.cyan}Pulling ${modelName}...${c.reset}`);
  const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: modelName, stream: true }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => `HTTP ${res.status}`);
    throw new Error(`Pull failed (${res.status}): ${errText}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let lastStatus = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const json = JSON.parse(line);
        if (json.error) throw new Error(json.error);
        if (json.total && json.completed !== undefined) {
          const pct = Math.round((json.completed / json.total) * 100);
          process.stdout.write(`\r${c.dim}${json.status || 'Downloading'}: ${pct}%${c.reset}   `);
        } else if (json.status && json.status !== lastStatus) {
          lastStatus = json.status;
          process.stdout.write(`\n${c.dim}${json.status}${c.reset}`);
        }
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
  }
  console.log(`\n${c.green}✅ Model ready: ${modelName}${c.reset}`);
}

// ── File Context Helper ───────────────────────────────────────────────────────
function readFileContext(filePath) {
  const abs = path.resolve(process.cwd(), filePath);
  if (!fs.existsSync(abs)) {
    throw new Error(`File not found: ${filePath}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isDirectory()) {
    throw new Error(`"${filePath}" is a directory; pass a file path.`);
  }
  const maxBytes = 64 * 1024;
  let content = fs.readFileSync(abs, 'utf8');
  if (content.length > maxBytes) {
    content = content.slice(0, maxBytes) + '\n... [truncated at 64KB]';
  }
  return `\n\n--- File: ${filePath} ---\n\`\`\`\n${content}\n\`\`\``;
}

function expandInlineAtFiles(input) {
  let context = '';
  const cleaned = input.replace(/(^|\s)@([^\s]+)/g, (full, space, target) => {
    const abs = path.resolve(process.cwd(), target);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      context += readFileContext(target);
      return `${space}${target}`;
    }
    return full;
  });
  return { prompt: cleaned.trim(), fileContext: context };
}

// ── CLI Help ──────────────────────────────────────────────────────────────────
function printHelp() {
  console.log(`
${c.bold}${c.red}wildGPT CLI${c.reset} v${VERSION} ${c.dim}(by Shishir)${c.reset}
Codebase-aware local AI chat & coding assistant powered by Ollama.

${c.bold}USAGE${c.reset}
  wildgpt                          Start codebase-aware interactive chat
  wildgpt "<prompt>"               Ask a one-shot question
  cat file.js | wildgpt "<prompt>" Pipe stdin as context to your prompt

${c.bold}SUBCOMMANDS${c.reset}
  chat                             Start interactive chat REPL
  models                           List installed Ollama models
  pull <model>                     Pull an Ollama model (e.g. llama3.2)
  status                           Check Ollama connectivity & active config
  config                           Show ~/.wildgpt/config.json
  config set <key> <value>         Update config (model, ollamaUrl, temperature, numCtx, systemPrompt)
  config reset                     Reset config to defaults
  server                           Start the wildGPT web UI server (http://localhost:3001)

${c.bold}OPTIONS${c.reset}
  -m, --model <name>               Model name to use
  -f, --file <path>                Attach file content to prompt (repeatable)
  -s, --system <prompt>            Override system prompt
  -t, --temp <number>              Temperature (0.0 - 2.0)
  -u, --url <url>                  Ollama URL (default: http://localhost:11434)
      --no-context                 Disable automatic workspace file tree context
      --no-tools                   Disable automatic read/search tools
      --no-stream                  Wait for full response instead of streaming
      --json                       Output JSON (implies --no-stream for one-shot)
  -v, --version                    Show version
  -h, --help                       Show this help

${c.bold}INTERACTIVE SLASH COMMANDS${c.reset}
  /help                            Show REPL commands
  /tree                            List files in current workspace
  /read <path> [start-end]         Read file into chat context (alias: /file)
  /grep <query>                    Search workspace code and add matches to context
  /run <cmd>                       Run a shell command locally
  /context                         Show current workspace context status
  /models                          List installed models
  /model <name>                    Switch active model
  /pull <name>                     Download an Ollama model
  /system [text]                   Show or change system prompt
  /temp [value]                    Show or change temperature
  /clear                           Clear conversation history
  /save <path>                     Save conversation to .json or .md
  /status                          Show current connection & model
  /exit                            Quit
`);
}

// ── Argument Parser ───────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = {
    files: [],
    stream: true,
    json: false,
    help: false,
    version: false,
    context: true,
    tools: true,
  };
  const positional = [];

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '-v' || arg === '--version') opts.version = true;
    else if (arg === '--no-stream') opts.stream = false;
    else if (arg === '--no-context') opts.context = false;
    else if (arg === '--no-tools') opts.tools = false;
    else if (arg === '--json') {
      opts.json = true;
      opts.stream = false;
    } else if ((arg === '-m' || arg === '--model') && argv[i + 1]) opts.model = argv[++i];
    else if ((arg === '-f' || arg === '--file') && argv[i + 1]) opts.files.push(argv[++i]);
    else if ((arg === '-s' || arg === '--system') && argv[i + 1]) opts.systemPrompt = argv[++i];
    else if ((arg === '-t' || arg === '--temp') && argv[i + 1]) opts.temperature = parseFloat(argv[++i]);
    else if ((arg === '-u' || arg === '--url') && argv[i + 1]) opts.ollamaUrl = argv[++i];
    else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}. Run "wildgpt --help" for usage.`);
    } else {
      positional.push(arg);
    }
  }
  return { opts, positional };
}

async function readPipedStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

// ── One-shot Runner ───────────────────────────────────────────────────────────
async function runOneShot(promptText, cfg, opts) {
  const cwd = process.cwd();
  const stdinText = await readPipedStdin();
  let fileContext = '';
  for (const f of opts.files) {
    fileContext += readFileContext(f);
  }
  const { prompt: cleanedPrompt, fileContext: atContext } = expandInlineAtFiles(promptText);
  let autoContext = '';
  if (opts.context && !atContext && opts.files.length === 0) {
    const auto = autoAttachProjectFiles(cleanedPrompt, cwd);
    autoContext = auto.contextText;
    if (auto.attached.length && process.stderr.isTTY) {
      process.stderr.write(`${c.dim}📎 Context: ${auto.attached.join(', ')}${c.reset}\n`);
    }
  }
  const fullContext = [
    stdinText ? `\n\n--- Stdin ---\n\`\`\`\n${stdinText}\n\`\`\`` : '',
    fileContext,
    atContext,
    autoContext,
  ]
    .filter(Boolean)
    .join('');

  const finalPrompt = (cleanedPrompt || 'Analyze the provided input.') + fullContext;
  const { model } = await resolveActiveModel(cfg.ollamaUrl, opts.model || cfg.model);

  const workspaceSummary = opts.context ? buildWorkspaceSummary(cwd) : '';
  const systemMsg = buildAgentSystemPrompt(
    opts.systemPrompt || cfg.systemPrompt,
    workspaceSummary,
    opts.context && opts.tools && !opts.json
  );

  const messages = [
    { role: 'system', content: systemMsg },
    { role: 'user', content: finalPrompt },
  ];

  const temp = Number.isFinite(opts.temperature) ? opts.temperature : cfg.temperature;
  const reply = await runAgentTurn({
    baseUrl: cfg.ollamaUrl,
    model,
    messages,
    temperature: temp,
    numCtx: cfg.numCtx || 8192,
    cwd,
    enableTools: opts.context && opts.tools && !opts.json,
    stream: opts.stream,
    onText: opts.stream ? (t) => process.stdout.write(t) : undefined,
  });

  if (opts.json) {
    console.log(JSON.stringify({ model, response: reply }, null, 2));
  } else if (!opts.stream) {
    console.log(reply);
  } else {
    process.stdout.write('\n');
  }
}

// ── Interactive REPL ──────────────────────────────────────────────────────────
async function runRepl(cfg, opts) {
  const cwd = process.cwd();
  let activeUrl = opts.ollamaUrl || cfg.ollamaUrl;
  let activeBaseSystem = opts.systemPrompt || cfg.systemPrompt;
  let activeTemp = Number.isFinite(opts.temperature) ? opts.temperature : cfg.temperature;
  let activeModel = '';
  let contextEnabled = opts.context;
  let toolsEnabled = opts.tools;
  let workspaceSummary = contextEnabled ? buildWorkspaceSummary(cwd) : '';

  try {
    const resolved = await resolveActiveModel(activeUrl, opts.model || cfg.model);
    activeModel = resolved.model;
  } catch (err) {
    console.error(`${c.yellow}⚠ ${err.message}${c.reset}`);
  }

  const workspaceName = path.basename(cwd);
  console.log(`\n${c.bold}${c.red}⚡ wildGPT CLI${c.reset} v${VERSION} ${c.dim}by Shishir${c.reset}`);
  console.log(
    `${c.dim}Workspace: ${workspaceName} · Model: ${activeModel || 'none'} · Type /help for commands${c.reset}\n`
  );

  const history = [];
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: `${c.red}you>${c.reset} `,
  });
  let closed = false;
  rl.on('close', () => {
    closed = true;
  });
  const safePrompt = () => {
    if (!closed) rl.prompt();
  };

  const loadedFiles = new Set();

  const sendTurn = async (userContent, skipAutoAttach = false) => {
    if (!activeModel) {
      try {
        const resolved = await resolveActiveModel(activeUrl, '');
        activeModel = resolved.model;
      } catch (e) {
        console.error(`${c.red}${e.message}${c.reset}`);
        return;
      }
    }

    let finalUserContent = userContent;
    if (contextEnabled && !skipAutoAttach) {
      const auto = autoAttachProjectFiles(userContent, cwd, loadedFiles);
      if (auto.attached.length > 0) {
        auto.attached.forEach((f) => loadedFiles.add(f));
        finalUserContent += auto.contextText;
        console.log(`${c.dim}📎 Loaded: ${auto.attached.join(', ')}${c.reset}`);
      }
    }

    const systemMsg = buildAgentSystemPrompt(
      activeBaseSystem,
      contextEnabled ? workspaceSummary : '',
      contextEnabled && toolsEnabled
    );

    const messages = [
      { role: 'system', content: systemMsg },
      ...history.slice(-16),
      { role: 'user', content: finalUserContent },
    ];

    process.stdout.write(`${c.cyan}wildgpt>${c.reset} `);
    try {
      const reply = await runAgentTurn({
        baseUrl: activeUrl,
        model: activeModel,
        messages,
        temperature: activeTemp,
        numCtx: cfg.numCtx || 8192,
        cwd,
        enableTools: contextEnabled && toolsEnabled,
        stream: true,
        onText: (tok) => process.stdout.write(tok),
      });
      process.stdout.write('\n\n');
      history.push({ role: 'user', content: finalUserContent });
      history.push({ role: 'assistant', content: reply });
    } catch (e) {
      console.error(`\n${c.red}Error:${c.reset} ${e.message}\n`);
    }
  };

  const handleSlash = async (line) => {
    const [cmd, ...rest] = line.slice(1).trim().split(/\s+/);
    const argStr = rest.join(' ').trim();

    if (cmd === 'exit' || cmd === 'quit' || cmd === 'q') {
      closed = true;
      rl.close();
      return 'exit';
    }
    if (cmd === 'help' || cmd === '?') {
      console.log(
        `\n${c.bold}Workspace:${c.reset} /tree, /read <path> [start-end], /grep <query>, /run <cmd>, /context\n${c.bold}Chat:${c.reset} /models, /model <name>, /pull <name>, /system [text], /temp [0-2], /clear, /save <file>, /status, /exit\n${c.dim}Tip: use @path/to/file inside any message to attach a file inline.${c.reset}\n`
      );
      return 'ok';
    }
    if (cmd === 'tree') {
      console.log(toolListFiles(cwd, argStr || '.'));
      return 'ok';
    }
    if (cmd === 'context') {
      if (argStr === 'off') contextEnabled = false;
      else if (argStr === 'on') {
        contextEnabled = true;
        workspaceSummary = buildWorkspaceSummary(cwd);
      } else if (argStr === 'refresh') {
        workspaceSummary = buildWorkspaceSummary(cwd);
      }
      console.log(
        `Workspace: ${cwd}\nContext: ${contextEnabled ? 'on' : 'off'}\nTools: ${toolsEnabled ? 'on' : 'off'}`
      );
      return 'ok';
    }
    if (cmd === 'read' || cmd === 'cat' || cmd === 'file') {
      const target = rest[0];
      if (!target) {
        console.log('Usage: /read <path> [start-end]');
        return 'ok';
      }
      try {
        let start = 1;
        let end = 150;
        if (rest[1] && /^\d+(-\d+)?$/.test(rest[1])) {
          const [s, e] = rest[1].split('-').map(Number);
          start = s;
          end = e || s + 149;
        }
        const out = toolReadFile(cwd, target, start, end);
        console.log(`\n${c.dim}${out}${c.reset}\n`);
        history.push({ role: 'user', content: `Here is ${target}:\n${out}` });
        history.push({ role: 'assistant', content: `Loaded ${target} into context.` });
      } catch (e) {
        console.error(`${c.red}Error:${c.reset} ${e.message}`);
      }
      return 'ok';
    }
    if (cmd === 'grep') {
      if (!argStr) {
        console.log('Usage: /grep <query>');
        return 'ok';
      }
      const hits = toolSearchCode(cwd, argStr);
      console.log(`\n${hits}\n`);
      history.push({ role: 'user', content: `Search results for "${argStr}":\n${hits}` });
      history.push({ role: 'assistant', content: `Noted search results for "${argStr}".` });
      return 'ok';
    }
    if (cmd === 'run') {
      if (!argStr) {
        console.log('Usage: /run <command>');
        return 'ok';
      }
      try {
        const out = execSync(argStr, { cwd, encoding: 'utf8', maxBuffer: 1024 * 1024 });
        console.log(out);
      } catch (e) {
        console.error(`${c.red}${e.stderr || e.message}${c.reset}`);
      }
      return 'ok';
    }
    if (cmd === 'clear') {
      history.length = 0;
      loadedFiles.clear();
      console.log(`${c.dim}Conversation cleared.${c.reset}`);
      return 'ok';
    }
    if (cmd === 'status') {
      console.log(
        `URL: ${activeUrl}\nModel: ${activeModel || 'none'}\nTemp: ${activeTemp}\nWorkspace: ${cwd}\nTurns: ${history.length / 2}`
      );
      return 'ok';
    }
    if (cmd === 'models') {
      try {
        const installed = await fetchModels(activeUrl);
        if (!installed.length) console.log('No models installed.');
        else {
          for (const m of installed) {
            const mark = m.name === activeModel ? `${c.green}*${c.reset}` : ' ';
            const gb = m.size ? `${(m.size / 1e9).toFixed(1)}GB` : '';
            console.log(` ${mark} ${m.name} ${c.dim}${gb}${c.reset}`);
          }
        }
      } catch (e) {
        console.error(`${c.red}Error:${c.reset} ${e.message}`);
      }
      return 'ok';
    }
    if (cmd === 'model') {
      if (!argStr) {
        console.log(`Active model: ${activeModel || 'none'}`);
        return 'ok';
      }
      try {
        const res = await resolveActiveModel(activeUrl, argStr);
        activeModel = res.model;
        console.log(`${c.green}Switched model → ${activeModel}${c.reset}`);
      } catch (e) {
        console.error(`${c.red}Error:${c.reset} ${e.message}`);
      }
      return 'ok';
    }
    if (cmd === 'pull') {
      if (!argStr) {
        console.log('Usage: /pull <model>');
        return 'ok';
      }
      try {
        await pullModel(activeUrl, argStr);
        if (!activeModel) activeModel = argStr;
      } catch (e) {
        console.error(`${c.red}Error:${c.reset} ${e.message}`);
      }
      return 'ok';
    }
    if (cmd === 'system') {
      if (!argStr) console.log(`System prompt: ${activeBaseSystem}`);
      else {
        activeBaseSystem = argStr;
        console.log(`${c.green}System prompt updated.${c.reset}`);
      }
      return 'ok';
    }
    if (cmd === 'temp') {
      const val = parseFloat(argStr);
      if (!argStr || Number.isNaN(val)) console.log(`Temperature: ${activeTemp}`);
      else {
        activeTemp = Math.max(0, Math.min(2, val));
        console.log(`${c.green}Temperature → ${activeTemp}${c.reset}`);
      }
      return 'ok';
    }
    if (cmd === 'save') {
      const outPath = argStr || `wildgpt-chat-${Date.now()}.md`;
      const absOut = path.resolve(cwd, outPath);
      if (outPath.endsWith('.json')) {
        fs.writeFileSync(absOut, JSON.stringify(history, null, 2), 'utf8');
      } else {
        const md = history
          .map((m) => `### ${m.role === 'user' ? 'You' : 'wildGPT'}\n\n${m.content}\n`)
          .join('\n---\n\n');
        fs.writeFileSync(absOut, md, 'utf8');
      }
      console.log(`${c.green}Saved to ${outPath}${c.reset}`);
      return 'ok';
    }

    console.log(`Unknown command "/${cmd}". Type /help.`);
    return 'ok';
  };

  safePrompt();
  for await (const rawLine of rl) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      safePrompt();
      continue;
    }
    if (trimmed.startsWith('/')) {
      const action = await handleSlash(trimmed);
      if (action === 'exit') break;
      safePrompt();
      continue;
    }
    try {
      const { prompt, fileContext } = expandInlineAtFiles(trimmed);
      await sendTurn(prompt + fileContext, Boolean(fileContext));
    } catch (e) {
      console.error(`${c.red}Error:${c.reset} ${e.message}`);
    }
    safePrompt();
  }
  console.log(`\n${c.dim}Bye!${c.reset}`);
}

// ── Main Entrypoint ───────────────────────────────────────────────────────────
async function main() {
  const { opts, positional } = parseArgs(process.argv.slice(2));
  if (opts.help) {
    printHelp();
    return;
  }
  if (opts.version) {
    console.log(`wildgpt-cli v${VERSION} (by Shishir)`);
    return;
  }

  const cfg = loadConfig();
  if (opts.ollamaUrl) cfg.ollamaUrl = opts.ollamaUrl;

  const cmd = positional[0];

  if (cmd === 'models') {
    const models = await fetchModels(cfg.ollamaUrl);
    if (!models.length) {
      console.log('No models installed. Pull one with: wildgpt pull godmoded/llama3-lexi-uncensored');
      return;
    }
    for (const m of models) {
      const gb = m.size ? `${(m.size / 1e9).toFixed(1)}GB` : '';
      console.log(`${m.name}${gb ? `\t${gb}` : ''}`);
    }
    return;
  }

  if (cmd === 'pull') {
    const modelName = positional[1];
    if (!modelName) throw new Error('Usage: wildgpt pull <model>');
    await pullModel(cfg.ollamaUrl, modelName);
    return;
  }

  if (cmd === 'status') {
    try {
      const models = await fetchModels(cfg.ollamaUrl);
      console.log(`Ollama:    connected (${cfg.ollamaUrl})`);
      console.log(`Models:    ${models.length ? models.map((m) => m.name).join(', ') : 'none installed'}`);
      console.log(`Default:   ${cfg.model || '(auto-select first installed)'}`);
      console.log(`Config:    ${CONFIG_PATH}`);
    } catch (e) {
      console.error(`Ollama:    disconnected (${cfg.ollamaUrl}) — ${e.message}`);
      process.exitCode = 1;
    }
    return;
  }

  if (cmd === 'config') {
    const action = positional[1];
    if (action === 'reset') {
      saveConfig(DEFAULT_CONFIG);
      console.log(`Reset config at ${CONFIG_PATH}`);
      return;
    }
    if (action === 'set') {
      const key = positional[2];
      const val = positional.slice(3).join(' ');
      if (!key || !val) throw new Error('Usage: wildgpt config set <key> <value>');
      if (!['ollamaUrl', 'model', 'temperature', 'numCtx', 'systemPrompt'].includes(key)) {
        throw new Error(
          `Unknown config key "${key}". Allowed: ollamaUrl, model, temperature, numCtx, systemPrompt`
        );
      }
      cfg[key] =
        key === 'temperature' ? parseFloat(val) : key === 'numCtx' ? parseInt(val, 10) : val;
      saveConfig(cfg);
      console.log(`Updated ${key} in ${CONFIG_PATH}`);
      return;
    }
    console.log(JSON.stringify(cfg, null, 2));
    return;
  }

  if (cmd === 'server') {
    const serverEntry = path.resolve(__dirname, '..', '..', 'server', 'index.js');
    if (!fs.existsSync(serverEntry)) {
      throw new Error(`Server entry not found at ${serverEntry}`);
    }
    const child = spawn('node', [serverEntry], { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }

  const stdinHasData = !process.stdin.isTTY;
  if (cmd === 'chat' || (positional.length === 0 && opts.files.length === 0 && !stdinHasData)) {
    await runRepl(cfg, opts);
    return;
  }

  const promptText = positional.join(' ');
  await runOneShot(promptText, cfg, opts);
}

main().catch((err) => {
  console.error(`${c.red}Error:${c.reset} ${err.message}`);
  process.exit(1);
});
