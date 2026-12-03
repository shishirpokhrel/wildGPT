# ⚡ wildGPT — Local AI Chat

A clean, self-hosted local AI chat interface powered by Ollama, built by **Shishir**.

Open **http://localhost:3001** directly — no password gate, no cloud keys, and all inference runs locally on your machine.

---

## ⚡ Quick Start

```bash
chmod +x install.sh && ./install.sh
```

Then start the server:

```bash
./start.sh
```

Open **http://localhost:3001** in your browser.

---

## 📋 Prerequisites

- Node.js 18+
- Ollama (installed automatically by `install.sh` / `install-linux.sh`, or from https://ollama.ai)
- macOS / Linux / WSL

---

## 🔧 Manual Setup

```bash
# 1. Install Ollama
curl -fsSL https://ollama.ai/install.sh | sh

# 2. Pull a local model
ollama pull godmoded/llama3-lexi-uncensored

# 3. Start Ollama
ollama serve

# 4. Install dependencies and build frontend
cd app && npm install && npm run build && cd ..
cd server && npm install && cd ..

# 5. Start wildGPT
./start.sh
```

---

## ✨ Features

- **Streaming Local Chat** — Real-time token streaming via your local Ollama server
- **Quick Model Switcher** — Switch between any installed Ollama models directly from the header
- **In-App Model Puller** — Pull new Ollama models (`llama3.2`, `mistral`, `godmoded/llama3-lexi-uncensored`, etc.) from **Settings → Models**
- **Code Blocks with Runner & Preview** — Copy code, run Python/JS/Bash snippets locally, or preview HTML output
- **Message Actions** — Edit & resend prompts, retry/regenerate responses, copy, delete, or read aloud
- **Custom System Prompt & Temperature** — Tune response behavior in **Settings → Preferences**
- **Dark & Light Themes** — Toggle theme cleanly from the header or Settings
- **Local Session Persistence & JSON Export/Import** — Chat history stays in your browser with one-click export/import

---

## ⌨️ Shortcuts

- `Enter` — Send message
- `Shift+Enter` — New line

---

## 🖥 wildGPT CLI (`wildgpt` / `wildgpt-cli`)

Link the CLI globally:
```bash
cd cli && npm link
```

Usage examples:
```bash
wildgpt                                  # Codebase-aware interactive chat REPL
wildgpt "explain this project"           # One-shot prompt with workspace context
git diff | wildgpt "review this diff"    # Pipe stdin as context
wildgpt -f server/index.js "find bugs"   # Attach file(s) with -f or @path
wildgpt models                           # List installed Ollama models
wildgpt pull llama3.2                    # Pull a model
wildgpt status                           # Check Ollama connection & config
wildgpt config set model llama3.2        # Save default model
wildgpt server                           # Launch the web UI server
```

---

## 🔌 Architecture

```
wildgpt/
├── app/                   # React + Vite + Tailwind frontend
│   ├── public/
│   │   └── wildgpt-logo.svg
│   └── src/App.tsx        # Chat UI, Settings, Code Runner & Preview
├── cli/                   # wildgpt / wildgpt-cli terminal tool
│   ├── bin/wildgpt.js
│   └── package.json
├── server/                # Express + WebSocket backend
│   └── index.js           # Ollama proxy API + code runner + static server
├── install.sh             # Quick installer
├── install-linux.sh       # Universal Linux installer
├── start.sh               # Production start
├── launch.sh              # Start server + open browser
└── dev.sh                 # Development mode (hot-reload)
```

---

**Crafted by Shishir**
