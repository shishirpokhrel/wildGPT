# ⚡ wildGPT — Linux Edition

A clean, self-hosted local AI chat interface powered by Ollama LLMs, crafted by **Shishir**.  
Supports **Pop!_OS · Kali Linux · Arch Linux · Ubuntu · Debian · Fedora · Manjaro · Mint · OpenSUSE** and macOS.

---

## ⚡ Quick Install (One Command)

```bash
chmod +x install-linux.sh && ./install-linux.sh
```

Then launch:

```bash
./launch.sh          # ← Starts server + opens browser automatically
# or
./start.sh           # ← Server only (visit http://localhost:3001)
# or
./run-electron.sh    # ← Native desktop window (optional)
```

**URL:** `http://localhost:3001`

---

## 🔧 What the installer does

1. Detects your distro and package manager
2. Installs Node.js 20 LTS (if not installed or too old)
3. Installs Ollama (local LLM runtime)
4. Waits for Ollama to be ready
5. Pulls the default local model (`godmoded/llama3-lexi-uncensored`)
6. Installs all npm dependencies
7. Builds the React frontend
8. Creates a systemd user service (`wildgpt.service`) for auto-start
9. Creates a `.desktop` launcher entry (`wildgpt.desktop`)

---

## 🚀 Launch Options

| Script | What it does |
|---|---|
| `./launch.sh` | Start server + auto-open browser |
| `./start.sh` | Start server only — visit `http://localhost:3001` |
| `./dev.sh` | Dev mode with hot-reload |
| `./run-electron.sh` | Native desktop window via Electron |
| `wildgpt` / `wildgpt-cli` | Terminal chat, file review (`-f`), and piped prompts |

### Auto-start on login (systemd)
```bash
systemctl --user enable wildgpt
systemctl --user start wildgpt
# Check status:
systemctl --user status wildgpt
```

---

## 🤖 Managing AI Models

Pull models via **Settings → Models** in the UI, or from your terminal:

```bash
ollama pull godmoded/llama3-lexi-uncensored
ollama pull llama3.2
ollama pull mistral

# List installed models
ollama list
```

---

## 🔌 Architecture

```
wildgpt/
├── install-linux.sh     ← Universal Linux installer
├── uninstall-linux.sh   ← Uninstaller
├── launch.sh            ← Start + browser
├── start.sh             ← Start server only
├── dev.sh               ← Dev mode (hot-reload)
├── app/                 ← React + Vite frontend
│   ├── public/wildgpt-logo.svg
│   ├── src/App.tsx      ← Chat UI & Settings
│   └── dist/            ← Built frontend
└── server/
    └── index.js         ← Express + WebSocket backend + Ollama proxy
```

---

## 🗑 Uninstall
```bash
./uninstall-linux.sh
```

---

## 🛠 Troubleshooting

**Port 3001 in use:**
```bash
kill $(lsof -ti:3001)
./start.sh
```

**Ollama not connecting:**
```bash
ollama serve &
curl http://localhost:11434/api/tags
```

**Model not installed:**
```bash
ollama pull godmoded/llama3-lexi-uncensored
```

**Frontend not built:**
```bash
cd app && npm run build
./start.sh
```
