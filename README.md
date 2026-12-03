# ⚡ wildGPT — Local AI Chat

A clean, self-hosted local AI chat interface and CLI powered by **Ollama**, built by **Shishir**.

Open **http://localhost:3001** directly — no password gate, no cloud API keys, and all inference runs locally on your machine.

---

## ⚡ Quick Start

### 1. Install
**macOS / Linux:**
```bash
chmod +x install.sh && ./install.sh
```

**Linux (full setup with systemd & desktop entry):**
```bash
chmod +x install-linux.sh && ./install-linux.sh
```
See [README-LINUX.md](README-LINUX.md) for Linux-specific options.

### 2. Start wildGPT
```bash
./start.sh
```
Then open **http://localhost:3001** in your browser.

---

## 🤖 Choosing & Adding Models

You can manage models directly in the web UI or from your terminal:

1. **Switch models anytime:** Use the model dropdown in the top bar or open **Settings → Models → Active Model**.
2. **Pull or add a new model in the UI:** Go to **Settings → Models → Add or Pull New Model**, type any Ollama model tag (e.g. `dolphin3`, `llama3.2`, `mistral`), and click **Pull & Activate** (or **Add & Activate** for custom tags).
3. **Pulled a model in your terminal?** Run `ollama pull <model>`, then click **Refresh** in the header model picker or **Settings → Models** — it will appear immediately and stay selected across reloads.

### Choosing a model for your RAM
| System RAM | Recommended model sizes | Examples |
|---|---|---|
| **8–16 GB** | 3B – 8B (`Q4_K_M`, ~2–5 GB) | `dolphin3`, `llama3.2`, `godmoded/llama3-lexi-uncensored`, `iamherebefore/anything-2:4b` |
| **32 GB+** | 14B – 8x7B+ (~9–26+ GB) | `dolphin-mixtral:8x7b`, larger quantized models |

> **Tip:** Models larger than your available RAM/VRAM (such as 26 GB+ models on a 16 GB machine) can stall while loading and time out after 3 minutes.

---

## ✨ Features

- **Streaming Local Chat** — Real-time token streaming via your local Ollama server (`http://localhost:11434` by default)
- **Live Model Switcher & In-App Puller** — Auto-discovers installed Ollama models, refreshes on demand, and lets you pull, add, and activate models from **Settings → Models**
- **Code Blocks with Runner & Live Preview** — Copy code, execute Python/JavaScript/Bash snippets locally, or preview HTML output in a sandboxed modal
- **Message Actions** — Edit & resend prompts, retry/regenerate responses, copy, delete, or read aloud
- **Custom System Prompt & Temperature** — Tune behavior in **Settings → Preferences** (leave System Prompt blank to use each model's built-in system prompt)
- **Dark & Light Themes** — Toggle cleanly from the header or Settings
- **Local Persistence & Export/Import** — Chat history, settings, and active model are saved in your browser with JSON export/import

---

## ⌨️ Shortcuts

- `Enter` — Send message
- `Shift + Enter` — New line

---

## 🖥 wildGPT CLI (`wildgpt` / `wildgpt-cli`)

If the CLI isn't linked globally yet, run:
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
wildgpt pull dolphin3                    # Pull a model
wildgpt status                           # Check Ollama connection & active config
wildgpt config set model dolphin3        # Save default model
wildgpt server                           # Launch the web UI server
```

---

## 🔧 Manual Setup

```bash
# 1. Install Ollama (https://ollama.ai)
curl -fsSL https://ollama.ai/install.sh | sh

# 2. Start Ollama and pull a model
ollama serve &
ollama pull godmoded/llama3-lexi-uncensored

# 3. Install dependencies and build the frontend
cd app && npm install && npm run build && cd ..
cd server && npm install && cd ..

# 4. (Optional) Link the CLI globally
cd cli && npm link && cd ..

# 5. Start wildGPT
./start.sh
```

Development mode (hot-reload):
```bash
./dev.sh
```

---

## 🛠 Troubleshooting

- **`wildgpt` / `wildgpt-cli` command not found:** Re-link from this repo:
  ```bash
  cd cli && npm link
  ```
- **Newly pulled model not showing up:** Click **Refresh** in **Settings → Models** (or the header model menu), or hard-refresh the browser (`Cmd + Shift + R` / `Ctrl + Shift + R`).
- **Port `3001` already in use:**
  ```bash
  kill $(lsof -ti:3001)
  ./start.sh
  ```
- **Request timeout / `ollama ps` is empty:** The selected model likely exceeds your available RAM/VRAM. Check `ollama list` and switch to a 4B–8B model.
- **Ollama disconnected:** Make sure Ollama is running (`ollama serve`) and reachable at the URL in **Settings → Models**.

---

## 🔌 Project Structure

```
wildgpt/
├── app/                   # React + Vite + Tailwind frontend
│   ├── public/
│   │   └── wildgpt-logo.svg
│   ├── src/App.tsx        # Chat UI, Model Manager, Settings, Code Runner & Preview
│   └── dist/              # Built frontend served by server/index.js
├── cli/                   # wildgpt / wildgpt-cli terminal tool
│   ├── bin/wildgpt.js
│   └── package.json
├── server/                # Express + WebSocket backend
│   └── index.js           # Ollama proxy API + code runner + static server
├── install.sh             # Quick installer
├── install-linux.sh       # Universal Linux installer
├── uninstall-linux.sh     # Linux uninstaller
├── start.sh               # Production start
├── launch.sh              # Start server + open browser
└── dev.sh                 # Development mode (hot-reload)
```

---

**Crafted by Shishir**
