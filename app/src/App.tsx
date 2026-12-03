import { Component, useState, useEffect, useRef, useCallback, type ReactNode } from 'react';
import './App.css';
import {
  Send, Sparkles, Moon, Sun, Settings, Database, CheckCircle2,
  RefreshCw, Square, RotateCcw, Copy, Check, Trash2, Edit3,
  X, Wifi, Play, Globe, Volume2, VolumeX, Plus, Download, Upload,
  ChevronDown, AlertTriangle
} from 'lucide-react';

// ─── Types ────────────────────────────────────────────────────────────────────
interface Message {
  id: string;
  type: 'user' | 'ai';
  content: string;
  timestamp: string;
  model?: string;
  isGenerating?: boolean;
  isError?: boolean;
}

interface LLMModel {
  id: string;
  name: string;
  ollamaModel: string;
  status: 'connected' | 'disconnected';
  size?: string;
  description: string;
  isCustom?: boolean;
}

interface SettingsState {
  theme: 'dark' | 'light';
  autoConnectOllama: boolean;
  ollamaUrl: string;
  temperature: number;
  systemPrompt: string;
}

// ─── Config & Constants ───────────────────────────────────────────────────────
const getServerUrl = () => {
  const loc = window.location;
  if (loc.port === '5173') return `${loc.protocol}//${loc.hostname}:3001`;
  return loc.origin;
};

const getWsUrl = () => {
  const loc = window.location;
  const wsProto = loc.protocol === 'https:' ? 'wss:' : 'ws:';
  const port = loc.port === '5173' ? '3001' : (loc.port || '3001');
  return `${wsProto}//${loc.hostname}:${port}`;
};

const SERVER_URL = getServerUrl();
const WS_URL = getWsUrl();

const STORAGE_MESSAGES_KEY = 'wildgpt_chat_messages';
const STORAGE_SETTINGS_KEY = 'wildgpt_chat_settings';
const STORAGE_ACTIVE_MODEL_KEY = 'wildgpt_active_model';
const STORAGE_CUSTOM_MODELS_KEY = 'wildgpt_custom_models';

const mergeWithCustomModels = (baseList: LLMModel[], customList: string[]): LLMModel[] => {
  const result = [...baseList];
  for (const raw of customList) {
    const tag = raw.trim();
    if (!tag) continue;
    const exists = result.some(
      m => m.id === tag || m.ollamaModel === tag || m.id === `${tag}:latest`
    );
    if (!exists) {
      result.push({
        id: tag,
        name: tag,
        ollamaModel: tag,
        status: 'disconnected',
        description: 'Custom model',
        isCustom: true,
      });
    }
  }
  return result;
};

const DEFAULT_MODELS: LLMModel[] = [
  {
    id: 'dolphin-mixtral:8x7b',
    name: 'dolphin-mixtral:8x7b',
    ollamaModel: 'dolphin-mixtral:8x7b',
    status: 'disconnected',
    size: '26.0GB',
    description: 'Uncensored Mixtral 8x7B MoE model',
  },
  {
    id: 'godmoded/llama3-lexi-uncensored',
    name: 'Llama3 Lexi (Ollama)',
    ollamaModel: 'godmoded/llama3-lexi-uncensored',
    status: 'disconnected',
    size: '4.9GB',
    description: 'Default local Ollama model',
  },
  {
    id: 'llama3.2',
    name: 'Llama 3.2 (Ollama)',
    ollamaModel: 'llama3.2',
    status: 'disconnected',
    size: '2.0GB',
    description: 'Fast lightweight local model',
  },
  {
    id: 'mistral',
    name: 'Mistral (Ollama)',
    ollamaModel: 'mistral',
    status: 'disconnected',
    size: '4.1GB',
    description: 'General-purpose local model',
  },
];

const STARTER_PROMPTS = [
  {
    title: 'Write clean code',
    prompt: 'Write a clean Python script that watches a directory and logs new files.',
  },
  {
    title: 'Explain simply',
    prompt: 'Explain how async/await and the event loop work in JavaScript with a short example.',
  },
  {
    title: 'Debug & optimize',
    prompt: 'Review this idea and suggest how to structure a fast REST API in Node.js.',
  },
  {
    title: 'Brainstorm',
    prompt: 'Give me 5 practical weekend project ideas using local LLMs and Ollama.',
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────
const cleanAssistantContent = (raw: string): string =>
  raw
    .replace(/<think>\s*<\/think>/gi, '')
    .replace(/<tool_call>\s*<\/tool_call>/gi, '')
    .replace(/^\s*(?:<\/?tool_call>\s*)+(?![\[{])/i, '')
    .replace(/^\s+/, '');

const detectLang = (code: string): string => {
  if (code.includes('import React') || code.includes('tsx')) return 'tsx';
  if (code.includes('def ') || (code.includes('import ') && code.includes(':'))) return 'python';
  if (code.includes('function') || code.includes('const ') || code.includes('let ')) return 'javascript';
  if (code.includes('<html') || code.includes('<!DOCTYPE')) return 'html';
  return 'text';
};

const renderInline = (text: string) => {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={i} className="font-semibold">{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 mx-0.5 rounded bg-red-500/15 text-red-400 font-mono text-[0.85em]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{tok}</span>;
  });
};

// ─── Brand Logo & Avatars ─────────────────────────────────────────────────────
const BrandLogo = ({ size = 32, className = '' }: { size?: number; className?: string }) => (
  <img
    src="/wildgpt-logo.svg"
    alt="wildGPT"
    width={size}
    height={size}
    className={`rounded-xl object-cover ${className}`}
  />
);

const AuthorBadge = ({ isDark }: { isDark: boolean }) => (
  <span
    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
      isDark
        ? 'bg-red-500/10 border-red-500/25 text-red-300'
        : 'bg-red-50 border-red-200 text-red-700'
    }`}
  >
    by Shishir
  </span>
);

// ─── Code Block ───────────────────────────────────────────────────────────────
const CodeBlockView = ({
  lang,
  code,
  isDark,
  onPreview,
}: {
  lang: string;
  code: string;
  isDark: boolean;
  onPreview: (html: string) => void;
}) => {
  const [copied, setCopied] = useState(false);
  const [output, setOutput] = useState('');
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const normalizedLang = (lang || detectLang(code)).toLowerCase();
  const canRun = ['python', 'py', 'javascript', 'js', 'bash', 'sh'].includes(normalizedLang);
  const isHtml = normalizedLang === 'html';

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleRun = () => {
    setRunning(true);
    setOutput('');
    setError('');
    try {
      const ws = new WebSocket(WS_URL);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'run_code', code, lang: normalizedLang }));
      ws.onmessage = (e) => {
        const d = JSON.parse(e.data);
        if (d.type === 'stdout') setOutput(p => p + d.data);
        if (d.type === 'stderr') setError(p => p + d.data);
        if (d.type === 'exit') {
          setRunning(false);
          ws.close();
        }
      };
      ws.onerror = () => {
        setError('Could not connect to code runner.');
        setRunning(false);
      };
    } catch {
      setError('Could not connect to code runner.');
      setRunning(false);
    }
  };

  return (
    <div
      className={`my-3 rounded-xl overflow-hidden border ${
        isDark ? 'border-white/10 bg-[#0d0f14]' : 'border-gray-200 bg-gray-900'
      }`}
    >
      <div className="flex items-center justify-between px-3.5 py-2 bg-white/[0.04] border-b border-white/10">
        <span className="text-[11px] font-mono uppercase tracking-wider text-gray-400">
          {normalizedLang}
        </span>
        <div className="flex items-center gap-1.5">
          {isHtml && (
            <button
              onClick={() => onPreview(code)}
              className="px-2 py-1 text-xs rounded-md bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 flex items-center gap-1 transition-colors"
            >
              <Globe size={11} /> Preview
            </button>
          )}
          {canRun && (
            <button
              onClick={handleRun}
              disabled={running}
              className="px-2 py-1 text-xs rounded-md bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 flex items-center gap-1 disabled:opacity-50 transition-colors"
            >
              <Play size={11} /> {running ? 'Running...' : 'Run'}
            </button>
          )}
          <button
            onClick={handleCopy}
            className="px-2 py-1 text-xs rounded-md bg-white/10 hover:bg-white/15 text-gray-200 flex items-center gap-1 transition-colors"
          >
            {copied ? <Check size={11} className="text-emerald-400" /> : <Copy size={11} />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </div>
      <pre className="p-3.5 text-[13px] font-mono text-gray-100 overflow-x-auto leading-relaxed">
        <code>{code}</code>
      </pre>
      {(output || error) && (
        <div className="border-t border-white/10 bg-black/40 p-3 space-y-1">
          <p className="text-[10px] uppercase tracking-wider text-gray-400">Output</p>
          {output && <pre className="text-xs text-emerald-300 font-mono whitespace-pre-wrap">{output}</pre>}
          {error && <pre className="text-xs text-red-400 font-mono whitespace-pre-wrap">{error}</pre>}
        </div>
      )}
    </div>
  );
};

// ─── Live HTML Preview Modal ──────────────────────────────────────────────────
const LivePreviewModal = ({
  code,
  isOpen,
  onClose,
}: {
  code: string;
  isOpen: boolean;
  onClose: () => void;
}) => {
  if (!isOpen) return null;
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        className="bg-[#12141a] border border-white/15 rounded-2xl w-full max-w-4xl h-[80vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2 text-sm font-medium text-white">
            <Globe size={16} className="text-red-400" /> HTML Preview
          </div>
          <button onClick={onClose} className="p-1 rounded-lg text-gray-400 hover:text-white hover:bg-white/10">
            <X size={18} />
          </button>
        </div>
        <iframe srcDoc={code} sandbox="allow-scripts" className="flex-1 w-full bg-white" title="HTML preview" />
      </div>
    </div>
  );
};

// ─── Header ───────────────────────────────────────────────────────────────────
const Header = ({
  isDark,
  onToggleTheme,
  onOpenSettings,
  onNewChat,
  models,
  activeModel,
  onSelectModel,
  onRefreshModels,
  isRefreshingModels,
  ollamaConnected,
  hasMessages,
}: {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
  onNewChat: () => void;
  models: LLMModel[];
  activeModel: string;
  onSelectModel: (id: string) => void;
  onRefreshModels: () => Promise<LLMModel[]>;
  isRefreshingModels: boolean;
  ollamaConnected: boolean;
  hasMessages: boolean;
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const current = models.find(m => m.id === activeModel);
  const label = current?.name || activeModel;

  const toggleMenu = () => {
    const nextOpen = !menuOpen;
    setMenuOpen(nextOpen);
    if (nextOpen) {
      onRefreshModels();
    }
  };

  return (
    <header
      className={`sticky top-0 z-40 h-16 px-4 md:px-6 flex items-center justify-between border-b backdrop-blur-xl transition-colors ${
        isDark
          ? 'bg-[#0b0c10]/85 border-white/10 text-white'
          : 'bg-white/85 border-gray-200 text-gray-900'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0">
        <BrandLogo size={32} className="shadow-md shadow-red-600/20 flex-shrink-0" />
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-semibold text-base tracking-tight truncate">wildGPT</span>
          <AuthorBadge isDark={isDark} />
        </div>
      </div>

      <div className="flex items-center gap-2">
        {/* Quick model picker */}
        <div className="relative">
          <button
            onClick={toggleMenu}
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              isDark
                ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-gray-200'
                : 'bg-gray-100 hover:bg-gray-200/80 border-gray-200 text-gray-800'
            }`}
            title="Switch model"
          >
            <span
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                ollamaConnected ? 'bg-emerald-500 shadow-[0_0_8px_#10b981]' : 'bg-amber-500'
              }`}
            />
            <span className="max-w-[140px] sm:max-w-[200px] truncate">{label}</span>
            <ChevronDown size={13} className="opacity-60" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
              <div
                className={`absolute right-0 mt-2 w-72 rounded-xl border shadow-xl z-50 overflow-hidden ${
                  isDark
                    ? 'bg-[#14161d] border-white/15 text-gray-100'
                    : 'bg-white border-gray-200 text-gray-900'
                }`}
              >
                <div className="px-3 py-2 text-[11px] uppercase tracking-wider opacity-70 border-b border-white/10 flex items-center justify-between">
                  <span>Select Model</span>
                  <div className="flex items-center gap-2">
                    <span>{ollamaConnected ? 'Online' : 'Offline'}</span>
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        onRefreshModels();
                      }}
                      disabled={isRefreshingModels}
                      title="Refresh installed models"
                      className="p-1 rounded hover:bg-white/10 text-red-400 disabled:opacity-40"
                    >
                      <RefreshCw size={12} className={isRefreshingModels ? 'animate-spin' : ''} />
                    </button>
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto p-1.5 space-y-1">
                  {models.map(m => (
                    <button
                      key={m.id}
                      onClick={() => {
                        onSelectModel(m.id);
                        setMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left text-xs transition-colors ${
                        activeModel === m.id
                          ? 'bg-red-600/20 text-red-400 font-medium'
                          : isDark
                          ? 'hover:bg-white/5 text-gray-200'
                          : 'hover:bg-gray-100 text-gray-800'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${
                            m.status === 'connected' ? 'bg-emerald-500' : 'bg-gray-500'
                          }`}
                        />
                        <span className="truncate">{m.name}</span>
                      </div>
                      {m.size && <span className="text-[11px] opacity-50 ml-2">{m.size}</span>}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="w-full px-3 py-2.5 text-xs text-red-400 hover:bg-red-500/10 border-t border-white/10 text-left font-medium"
                >
                  Manage / Pull Models in Settings →
                </button>
              </div>
            </>
          )}
        </div>

        {hasMessages && (
          <button
            onClick={onNewChat}
            title="New chat"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
              isDark
                ? 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-gray-200'
                : 'bg-gray-100 hover:bg-gray-200/80 border-gray-200 text-gray-800'
            }`}
          >
            <Plus size={14} />
            <span className="hidden sm:inline">New Chat</span>
          </button>
        )}

        <button
          onClick={onToggleTheme}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className={`p-2 rounded-xl transition-colors ${
            isDark ? 'hover:bg-white/10 text-gray-300' : 'hover:bg-gray-100 text-gray-700'
          }`}
        >
          {isDark ? <Sun size={18} /> : <Moon size={18} />}
        </button>

        <button
          onClick={onOpenSettings}
          title="Settings"
          className={`p-2 rounded-xl transition-colors ${
            isDark ? 'hover:bg-white/10 text-gray-300' : 'hover:bg-gray-100 text-gray-700'
          }`}
        >
          <Settings size={18} />
        </button>
      </div>
    </header>
  );
};

// ─── Message Bubbles ──────────────────────────────────────────────────────────
const MessageItem = ({
  message,
  isDark,
  isLastGenerating,
  onCopy,
  onEdit,
  onDelete,
  onRegenerate,
  onPreviewHtml,
  onOpenSettings,
}: {
  message: Message;
  isDark: boolean;
  isLastGenerating: boolean;
  onCopy: () => void;
  onEdit: (newContent: string) => void;
  onDelete: () => void;
  onRegenerate: () => void;
  onPreviewHtml: (code: string) => void;
  onOpenSettings: () => void;
}) => {
  const rawContent = typeof message.content === 'string' ? message.content : String(message.content ?? '');
  const safeContent = message.type === 'ai' ? cleanAssistantContent(rawContent) : rawContent;
  const [copied, setCopied] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState(safeContent);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(safeContent);
    setCopied(true);
    onCopy();
    setTimeout(() => setCopied(false), 1800);
  };

  const toggleSpeak = () => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (isSpeaking) {
      window.speechSynthesis.cancel();
      setIsSpeaking(false);
      return;
    }
    const cleanText = safeContent.replace(/```[\s\S]*?```/g, ' code block ');
    const utt = new SpeechSynthesisUtterance(cleanText);
    utt.onend = () => setIsSpeaking(false);
    window.speechSynthesis.speak(utt);
    setIsSpeaking(true);
  };

  if (message.type === 'user') {
    return (
      <div className="group flex justify-end animate-fadeIn">
        <div className="max-w-[85%] sm:max-w-[75%] flex flex-col items-end gap-1.5">
          {isEditing ? (
            <div className="w-full min-w-[260px] sm:min-w-[380px] space-y-2">
              <textarea
                value={editText}
                onChange={e => setEditText(e.target.value)}
                rows={3}
                className={`w-full p-3 rounded-2xl text-sm border outline-none resize-y ${
                  isDark
                    ? 'bg-[#161922] border-red-500/40 text-white'
                    : 'bg-white border-red-300 text-gray-900'
                }`}
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => {
                    setIsEditing(false);
                    setEditText(message.content);
                  }}
                  className="px-3 py-1.5 text-xs rounded-lg bg-gray-500/20 hover:bg-gray-500/30"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (editText.trim()) {
                      setIsEditing(false);
                      onEdit(editText.trim());
                    }
                  }}
                  className="px-3 py-1.5 text-xs rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium"
                >
                  Save & Send
                </button>
              </div>
            </div>
          ) : (
            <div className="px-4 py-3 rounded-2xl rounded-tr-sm bg-gradient-to-br from-red-600 to-red-700 text-white text-sm leading-relaxed shadow-md shadow-red-900/20 whitespace-pre-wrap break-words">
              {message.content}
            </div>
          )}

          <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="text-[11px] opacity-50 mr-1">{message.timestamp}</span>
            <button
              onClick={handleCopy}
              title="Copy"
              className="p-1 rounded-md opacity-60 hover:opacity-100 hover:bg-red-500/15"
            >
              {copied ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
            </button>
            <button
              onClick={() => {
                setEditText(message.content);
                setIsEditing(true);
              }}
              title="Edit & resend"
              className="p-1 rounded-md opacity-60 hover:opacity-100 hover:bg-red-500/15"
            >
              <Edit3 size={13} />
            </button>
            <button
              onClick={onDelete}
              title="Delete"
              className="p-1 rounded-md opacity-60 hover:opacity-100 hover:text-red-400 hover:bg-red-500/15"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // AI message rendering with fenced code blocks + clean text paragraphs
  const renderRichContent = (raw: string) => {
    const parts = raw.split(/(```[\s\S]*?```)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('```')) {
        const match = part.match(/^```([\w+-]*)\n?([\s\S]*?)```$/);
        if (match) {
          return (
            <CodeBlockView
              key={idx}
              lang={match[1]}
              code={match[2].trimEnd()}
              isDark={isDark}
              onPreview={onPreviewHtml}
            />
          );
        }
      }
      if (!part) return null;
      return (
        <div key={idx} className="whitespace-pre-wrap leading-relaxed break-words">
          {renderInline(part)}
        </div>
      );
    });
  };

  return (
    <div className="group flex items-start gap-3 animate-fadeIn">
      <BrandLogo size={30} className="flex-shrink-0 mt-0.5 ring-1 ring-red-500/30" />
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1.5">
          <span className="text-xs font-semibold">wildGPT</span>
          {message.model && (
            <span className="text-[11px] opacity-50 truncate max-w-[200px]">{message.model}</span>
          )}
          <span className="text-[11px] opacity-40">{message.timestamp}</span>
        </div>

        <div
          className={`px-4 py-3.5 rounded-2xl rounded-tl-sm text-sm border transition-colors ${
            message.isError
              ? isDark
                ? 'bg-amber-950/25 border-amber-500/35 text-amber-100'
                : 'bg-amber-50 border-amber-300 text-amber-950'
              : isDark
              ? 'bg-[#13161f] border-white/10 text-gray-100'
              : 'bg-white border-gray-200 text-gray-900 shadow-sm'
          }`}
        >
          {safeContent ? (
            renderRichContent(safeContent)
          ) : isLastGenerating ? (
            <div className="flex items-center gap-2 text-red-400 text-xs py-1">
              <Sparkles size={14} className="animate-pulse" />
              <span>Thinking...</span>
            </div>
          ) : null}
          {isLastGenerating && safeContent && <span className="typing-cursor ml-0.5" />}

          {message.isError && (
            <div className="mt-3 pt-2.5 border-t border-amber-500/20 flex items-center gap-2">
              <AlertTriangle size={14} className="text-amber-400 flex-shrink-0" />
              <button
                onClick={onOpenSettings}
                className="text-xs font-medium text-amber-400 hover:underline"
              >
                Open Settings → Models
              </button>
            </div>
          )}
        </div>

        {!isLastGenerating && (
          <div className="flex items-center gap-1 mt-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              onClick={handleCopy}
              title="Copy response"
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs opacity-65 hover:opacity-100 hover:bg-red-500/15"
            >
              {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
            <button
              onClick={onRegenerate}
              title="Regenerate"
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs opacity-65 hover:opacity-100 hover:bg-red-500/15"
            >
              <RotateCcw size={12} />
              <span>Retry</span>
            </button>
            <button
              onClick={toggleSpeak}
              title={isSpeaking ? 'Stop reading' : 'Read aloud'}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs opacity-65 hover:opacity-100 hover:bg-red-500/15"
            >
              {isSpeaking ? <VolumeX size={12} /> : <Volume2 size={12} />}
              <span>{isSpeaking ? 'Stop' : 'Speak'}</span>
            </button>
            <button
              onClick={onDelete}
              title="Delete"
              className="p-1 rounded-md opacity-65 hover:opacity-100 hover:text-red-400 hover:bg-red-500/15"
            >
              <Trash2 size={12} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ─── Settings Modal ───────────────────────────────────────────────────────────
const SettingsModal = ({
  isOpen,
  onClose,
  isDark,
  settings,
  onSettingsChange,
  models,
  activeModel,
  onSelectModel,
  onAddCustomModel,
  onRemoveCustomModel,
  onConnectOllama,
  isOllamaConnecting,
  ollamaConnected,
  messages,
  onImportMessages,
  onClearChat,
}: {
  isOpen: boolean;
  onClose: () => void;
  isDark: boolean;
  settings: SettingsState;
  onSettingsChange: (s: SettingsState) => void;
  models: LLMModel[];
  activeModel: string;
  onSelectModel: (id: string) => void;
  onAddCustomModel: (name: string, activate: boolean) => string;
  onRemoveCustomModel: (id: string) => void;
  onConnectOllama: () => Promise<LLMModel[]>;
  isOllamaConnecting: boolean;
  ollamaConnected: boolean;
  messages: Message[];
  onImportMessages: (msgs: Message[]) => void;
  onClearChat: () => void;
}) => {
  const [tab, setTab] = useState<'models' | 'preferences'>('models');
  const [pullModelName, setPullModelName] = useState('');
  const [activateOnAdd, setActivateOnAdd] = useState(true);
  const [pullStatus, setPullStatus] = useState('');
  const [isPulling, setIsPulling] = useState(false);
  const wasOpenRef = useRef(false);

  // Refresh installed Ollama models automatically whenever Settings opens
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      onConnectOllama();
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, onConnectOllama]);

  const findMatchingModelId = (targetName: string, list: LLMModel[]) => {
    const exact = list.find(m => m.id === targetName || m.ollamaModel === targetName);
    if (exact) return exact.id;
    const withLatest = list.find(
      m => m.id === `${targetName}:latest` || m.id.replace(/:latest$/, '') === targetName
    );
    return withLatest?.id;
  };

  const handlePullModel = async (overrideName?: string) => {
    const name = (overrideName ?? pullModelName).trim();
    if (!name || isPulling) return;
    setIsPulling(true);
    setPullStatus(`Pulling ${name}...`);
    try {
      const res = await fetch(`${SERVER_URL}/api/ollama/pull`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: name, ollamaUrl: settings.ollamaUrl }),
      });
      if (!res.ok || !res.body) {
        setPullStatus(`Pull failed (HTTP ${res.status})`);
        setIsPulling(false);
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let hadError = false;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });
        const lines = sseBuffer.split('\n');
        sseBuffer = lines.pop() ?? '';
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          if (line === 'data: [DONE]') break;
          try {
            const json = JSON.parse(line.slice(6));
            if (json.error) {
              setPullStatus(`Error: ${json.error}`);
              hadError = true;
            } else if (json.total && json.completed !== undefined) {
              const pct = Math.round((json.completed / json.total) * 100);
              setPullStatus(`${json.status || 'Downloading'}: ${pct}%`);
            } else if (json.status) {
              setPullStatus(json.status);
            }
          } catch {}
        }
      }
      if (!hadError) {
        const refreshed = await onConnectOllama();
        const matchedId = findMatchingModelId(name, refreshed);
        if (activateOnAdd) {
          const targetId = matchedId || onAddCustomModel(name, true);
          onSelectModel(targetId);
          setPullStatus(`Ready & activated: ${targetId}`);
        } else {
          setPullStatus(`Ready: ${matchedId || name}`);
        }
        if (!overrideName) setPullModelName('');
      }
    } catch (e: any) {
      setPullStatus(`Pull error: ${e.message}`);
    }
    setIsPulling(false);
  };

  const handleAddModel = () => {
    const name = pullModelName.trim();
    if (!name || isPulling) return;
    const existingId = findMatchingModelId(name, models);
    if (existingId) {
      if (activateOnAdd) {
        onSelectModel(existingId);
        setPullStatus(`Activated: ${existingId}`);
      } else {
        setPullStatus(`Already in model list: ${existingId}`);
      }
      setPullModelName('');
      return;
    }
    const addedId = onAddCustomModel(name, activateOnAdd);
    setPullStatus(activateOnAdd ? `Added & activated: ${addedId}` : `Added to list: ${addedId}`);
    setPullModelName('');
  };

  const handleExport = () => {
    const blob = new Blob([JSON.stringify(messages, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `wildgpt-chat-${Date.now()}.json`;
    a.click();
  };

  const handleImportFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(String(e.target?.result || '[]'));
        if (Array.isArray(parsed)) {
          onImportMessages(parsed);
          onClose();
        }
      } catch {
        alert('Invalid chat JSON file.');
      }
    };
    reader.readAsText(file);
  };

  const hasConnectedModel = models.some(m => m.status === 'connected');

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className={`w-full max-w-xl max-h-[85vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden animate-scaleIn ${
          isDark
            ? 'bg-[#12141c] border-white/15 text-white'
            : 'bg-white border-gray-200 text-gray-900'
        }`}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <Settings size={18} className="text-red-400" />
            <h2 className="text-base font-semibold">Settings</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg opacity-70 hover:opacity-100 hover:bg-red-500/15"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex border-b border-white/10">
          {(['models', 'preferences'] as const).map(t => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 py-3 text-sm font-medium capitalize transition-colors ${
                tab === t
                  ? 'text-red-400 border-b-2 border-red-500'
                  : 'opacity-60 hover:opacity-100'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto space-y-5">
          {tab === 'models' && (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <Database size={15} className="text-red-400" /> Ollama URL
                  </label>
                  <span
                    className={`text-xs px-2 py-0.5 rounded-full ${
                      ollamaConnected
                        ? 'bg-emerald-500/15 text-emerald-400'
                        : 'bg-red-500/15 text-red-400'
                    }`}
                  >
                    {ollamaConnected ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={settings.ollamaUrl}
                    onChange={e => onSettingsChange({ ...settings, ollamaUrl: e.target.value })}
                    placeholder="http://localhost:11434"
                    className={`flex-1 px-3.5 py-2.5 rounded-xl text-sm border outline-none focus:border-red-500 ${
                      isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'
                    }`}
                  />
                  <button
                    onClick={onConnectOllama}
                    disabled={isOllamaConnecting}
                    className="px-4 py-2.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/30 text-red-400 text-sm font-medium flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isOllamaConnecting ? <RefreshCw size={15} className="animate-spin" /> : <Wifi size={15} />}
                    {isOllamaConnecting ? 'Checking' : 'Refresh'}
                  </button>
                </div>
              </div>

              {ollamaConnected && !hasConnectedModel && (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300 space-y-1">
                  <p className="font-medium">Ollama is running, but no models are installed yet.</p>
                  <p className="opacity-80">Pull a model below to start chatting.</p>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Active Model</p>
                  <span className="text-xs font-mono text-red-400 truncate max-w-[260px]">
                    {activeModel}
                  </span>
                </div>
                <select
                  value={activeModel}
                  onChange={e => onSelectModel(e.target.value)}
                  className={`w-full px-3.5 py-2.5 rounded-xl text-sm border outline-none focus:border-red-500 ${
                    isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'
                  }`}
                >
                  {models.map(m => (
                    <option key={m.id} value={m.id} className={isDark ? 'bg-[#12141c] text-white' : 'bg-white text-gray-900'}>
                      {m.name} {m.size ? `(${m.size})` : ''} — {m.status === 'connected' ? 'Installed' : 'Not pulled'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5">
                <p className="text-sm font-medium">Add or Pull New Model</p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pullModelName}
                    onChange={e => setPullModelName(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddModel();
                      }
                    }}
                    placeholder="e.g. dolphin3, llama3.2, mistral"
                    className={`flex-1 px-3.5 py-2 rounded-xl text-sm border outline-none focus:border-red-500 ${
                      isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'
                    }`}
                  />
                  <button
                    onClick={handleAddModel}
                    disabled={isPulling || !pullModelName.trim()}
                    title="Add model tag to list (and activate if checked)"
                    className={`px-3.5 py-2 rounded-xl text-sm font-medium border disabled:opacity-40 transition-colors ${
                      isDark
                        ? 'bg-white/10 hover:bg-white/15 border-white/15 text-white'
                        : 'bg-gray-100 hover:bg-gray-200 border-gray-300 text-gray-900'
                    }`}
                  >
                    {activateOnAdd ? 'Add & Activate' : 'Add'}
                  </button>
                  <button
                    onClick={() => handlePullModel()}
                    disabled={isPulling || !pullModelName.trim()}
                    title="Pull model from Ollama registry"
                    className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white text-sm font-medium"
                  >
                    {isPulling ? 'Pulling...' : activateOnAdd ? 'Pull & Activate' : 'Pull'}
                  </button>
                </div>
                <label className="inline-flex items-center gap-2 text-xs opacity-80 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={activateOnAdd}
                    onChange={e => setActivateOnAdd(e.target.checked)}
                    className="accent-red-500 rounded"
                  />
                  Activate new model automatically after adding / pulling
                </label>
                {pullStatus && <p className="text-xs font-mono opacity-80">{pullStatus}</p>}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-medium">Available Models</p>
                  <button
                    type="button"
                    onClick={() => onConnectOllama()}
                    disabled={isOllamaConnecting}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium text-red-400 hover:bg-red-500/10 disabled:opacity-40"
                  >
                    <RefreshCw size={12} className={isOllamaConnecting ? 'animate-spin' : ''} />
                    {isOllamaConnecting ? 'Refreshing...' : 'Refresh'}
                  </button>
                </div>
                <div className="space-y-2">
                  {models.map(m => {
                    const isActive = activeModel === m.id;
                    return (
                      <div
                        key={m.id}
                        onClick={() => onSelectModel(m.id)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={e => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            onSelectModel(m.id);
                          }
                        }}
                        className={`w-full flex items-center justify-between p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-red-600/15 border-red-500/40'
                            : isDark
                            ? 'bg-black/25 border-white/10 hover:bg-white/[0.04]'
                            : 'bg-gray-50 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full flex-shrink-0 ${
                              m.status === 'connected' ? 'bg-emerald-500' : 'bg-gray-500'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{m.name}</p>
                            <p className="text-xs opacity-60 truncate">{m.description}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                          {m.size && <span className="text-xs opacity-50">{m.size}</span>}
                          {m.status !== 'connected' && ollamaConnected && (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                handlePullModel(m.ollamaModel);
                              }}
                              disabled={isPulling}
                              className="px-2 py-1 rounded-lg text-[11px] font-medium bg-red-600/20 hover:bg-red-600/30 text-red-400 border border-red-500/30 disabled:opacity-40"
                            >
                              Pull
                            </button>
                          )}
                          {m.isCustom && (
                            <button
                              type="button"
                              title="Remove custom model"
                              onClick={e => {
                                e.stopPropagation();
                                onRemoveCustomModel(m.id);
                              }}
                              className="p-1 rounded-lg opacity-60 hover:opacity-100 hover:text-red-400 hover:bg-red-500/15"
                            >
                              <X size={14} />
                            </button>
                          )}
                          {isActive ? (
                            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                              <CheckCircle2 size={12} /> Active
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={e => {
                                e.stopPropagation();
                                onSelectModel(m.id);
                              }}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                                isDark
                                  ? 'bg-white/10 hover:bg-white/15 border-white/15 text-gray-200'
                                  : 'bg-white hover:bg-gray-100 border-gray-300 text-gray-800'
                              }`}
                            >
                              Activate
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'preferences' && (
            <>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium">Appearance</p>
                  <p className="text-xs opacity-60">Switch between Dark and Light theme</p>
                </div>
                <div className="flex gap-2">
                  {(['dark', 'light'] as const).map(theme => (
                    <button
                      key={theme}
                      onClick={() => onSettingsChange({ ...settings, theme })}
                      className={`px-3 py-1.5 rounded-lg text-xs capitalize font-medium ${
                        settings.theme === theme
                          ? 'bg-red-600 text-white'
                          : isDark
                          ? 'bg-white/10 text-gray-300'
                          : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {theme}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex justify-between mb-1.5">
                  <span className="text-sm font-medium">Temperature</span>
                  <span className="text-sm font-mono text-red-400">{settings.temperature}</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="2"
                  step="0.1"
                  value={settings.temperature}
                  onChange={e => onSettingsChange({ ...settings, temperature: parseFloat(e.target.value) })}
                  className="w-full h-2 rounded-lg accent-red-500 cursor-pointer"
                />
                <p className="text-xs opacity-60 mt-1">Lower is more focused; higher is more creative.</p>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-medium">System Prompt</span>
                  {settings.systemPrompt && (
                    <button
                      onClick={() => onSettingsChange({ ...settings, systemPrompt: '' })}
                      className="text-xs text-red-400 hover:underline"
                    >
                      Reset
                    </button>
                  )}
                </div>
                <textarea
                  value={settings.systemPrompt}
                  onChange={e => onSettingsChange({ ...settings, systemPrompt: e.target.value })}
                  rows={4}
                  placeholder="Optional instructions prepended to every conversation..."
                  className={`w-full p-3 rounded-xl text-sm border outline-none focus:border-red-500 resize-y font-mono ${
                    isDark ? 'bg-black/30 border-white/10 text-white' : 'bg-gray-50 border-gray-200 text-gray-900'
                  }`}
                />
              </div>

              <div className="pt-2 border-t border-white/10 flex flex-wrap gap-2">
                <button
                  onClick={handleExport}
                  disabled={messages.length === 0}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-red-600/15 hover:bg-red-600/25 text-red-400 border border-red-500/25 disabled:opacity-40"
                >
                  <Download size={14} /> Export Chat
                </button>
                <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium bg-white/10 hover:bg-white/15 cursor-pointer">
                  <Upload size={14} /> Import JSON
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={e => e.target.files?.[0] && handleImportFile(e.target.files[0])}
                  />
                </label>
                <button
                  onClick={() => {
                    onClearChat();
                    onClose();
                  }}
                  disabled={messages.length === 0}
                  className="ml-auto flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/15 disabled:opacity-40"
                >
                  <Trash2 size={14} /> Clear History
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const sanitizeMessages = (raw: unknown): Message[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is Record<string, any> => Boolean(m && typeof m === 'object'))
    .map((m, idx) => ({
      id: typeof m.id === 'string' ? m.id : `${Date.now()}-${idx}`,
      type: m.type === 'user' ? 'user' : 'ai',
      content: typeof m.content === 'string' ? m.content : String(m.content ?? ''),
      timestamp: typeof m.timestamp === 'string' ? m.timestamp : '',
      model: typeof m.model === 'string' ? m.model : undefined,
      isGenerating: false,
      isError: Boolean(m.isError),
    }));
};

class ChatErrorBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean; message: string }
> {
  state = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected UI error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0b0c10] text-white flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-red-500/30 bg-[#13161f] p-6 space-y-4 text-center">
            <h2 className="text-lg font-semibold text-red-400">Something went wrong rendering chat</h2>
            <p className="text-xs text-gray-400 font-mono break-words">{this.state.message}</p>
            <button
              onClick={() => {
                try { localStorage.removeItem(STORAGE_MESSAGES_KEY); } catch {}
                window.location.reload();
              }}
              className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-medium"
            >
              Reset Chat & Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── Main App ─────────────────────────────────────────────────────────────────
function ChatApp() {
  const [settings, setSettings] = useState<SettingsState>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_SETTINGS_KEY);
      if (saved) return { theme: 'dark', autoConnectOllama: true, ollamaUrl: 'http://localhost:11434', temperature: 0.7, systemPrompt: '', ...JSON.parse(saved) };
    } catch {}
    return {
      theme: 'dark',
      autoConnectOllama: true,
      ollamaUrl: 'http://localhost:11434',
      temperature: 0.7,
      systemPrompt: '',
    };
  });

  const [messages, setMessages] = useState<Message[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_MESSAGES_KEY);
      if (saved) return sanitizeMessages(JSON.parse(saved));
    } catch {}
    return [];
  });

  const [customModels, setCustomModels] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CUSTOM_MODELS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
      }
    } catch {}
    return [];
  });

  const [models, setModels] = useState<LLMModel[]>(() =>
    mergeWithCustomModels(DEFAULT_MODELS, customModels)
  );
  const [activeModel, setActiveModel] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_ACTIVE_MODEL_KEY) || DEFAULT_MODELS[0].id;
    } catch {}
    return DEFAULT_MODELS[0].id;
  });
  const [ollamaConnected, setOllamaConnected] = useState(false);
  const [isOllamaConnecting, setIsOllamaConnecting] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [inputValue, setInputValue] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [showPreview, setShowPreview] = useState(false);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const isDark = settings.theme === 'dark';

  useEffect(() => {
    document.documentElement.classList.toggle('light', !isDark);
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {}
  }, [settings, isDark]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_MESSAGES_KEY, JSON.stringify(messages));
    } catch {}
  }, [messages]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_MODEL_KEY, activeModel);
    } catch {}
  }, [activeModel]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_MODELS_KEY, JSON.stringify(customModels));
    } catch {}
  }, [customModels]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isGenerating]);

  // Keep chat input focused on load, after generation completes, and when typing anywhere
  useEffect(() => {
    if (!isGenerating && !showSettings && !showPreview) {
      textareaRef.current?.focus();
    }
  }, [isGenerating, showSettings, showPreview]);

  useEffect(() => {
    const onGlobalKeyDown = (e: KeyboardEvent) => {
      if (showSettings || showPreview || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.length !== 1) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) return;
      textareaRef.current?.focus();
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, [showSettings, showPreview]);

  const resolveModelTag = useCallback(
    (modelId = activeModel) => {
      const found = models.find(m => m.id === modelId);
      return found?.ollamaModel || found?.id || modelId || 'dolphin-mixtral:8x7b';
    },
    [models, activeModel]
  );

  const handleAddCustomModel = useCallback((rawName: string, activate: boolean) => {
    const tag = rawName.trim();
    setCustomModels(prev => (prev.includes(tag) ? prev : [...prev, tag]));
    setModels(prev => mergeWithCustomModels(prev, [tag]));
    if (activate) setActiveModel(tag);
    return tag;
  }, []);

  const handleRemoveCustomModel = useCallback(
    (id: string) => {
      setCustomModels(prev => prev.filter(c => c !== id));
      const next = models.filter(m => !(m.id === id && m.isCustom));
      setModels(next);
      if (activeModel === id && next.length > 0) {
        setActiveModel(next[0].id);
      }
    },
    [activeModel, models]
  );

  const handleConnectOllama = useCallback(async (): Promise<LLMModel[]> => {
    setIsOllamaConnecting(true);
    let nextList: LLMModel[] = [];
    try {
      const res = await fetch(
        `${SERVER_URL}/api/ollama/status?url=${encodeURIComponent(settings.ollamaUrl)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (data.connected) {
        setOllamaConnected(true);
        const modelsRes = await fetch(
          `${SERVER_URL}/api/ollama/models?url=${encodeURIComponent(settings.ollamaUrl)}`,
          { cache: 'no-store' }
        );
        const modelsData = await modelsRes.json();
        const installed: LLMModel[] = (modelsData.models || []).map((m: any) => ({
          id: m.name,
          name: m.name,
          ollamaModel: m.name,
          status: 'connected' as const,
          size: m.size ? `${(m.size / 1e9).toFixed(1)}GB` : undefined,
          description: 'Installed Ollama model',
        }));

        const base = installed.length > 0 ? installed : DEFAULT_MODELS;
        nextList = mergeWithCustomModels(base, customModels);
        setModels(nextList);

        if (installed.length > 0) {
          setActiveModel(prev => {
            const exact = nextList.find(m => m.id === prev || m.id === `${prev}:latest`);
            return exact ? exact.id : installed[0].id;
          });
        }
      } else {
        setOllamaConnected(false);
        nextList = mergeWithCustomModels(DEFAULT_MODELS, customModels).map(m => ({
          ...m,
          status: 'disconnected' as const,
        }));
        setModels(nextList);
      }
    } catch {
      setOllamaConnected(false);
      nextList = mergeWithCustomModels(DEFAULT_MODELS, customModels).map(m => ({
        ...m,
        status: 'disconnected' as const,
      }));
      setModels(nextList);
    }
    setIsOllamaConnecting(false);
    return nextList;
  }, [settings.ollamaUrl, customModels]);

  useEffect(() => {
    handleConnectOllama();
  }, [handleConnectOllama]);

  const handleStopGeneration = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsGenerating(false);
    setMessages(prev => prev.map(m => (m.isGenerating ? { ...m, isGenerating: false } : m)));
  };

  const buildHistory = (historySource: Message[], nextUserText: string) => {
    const sys = settings.systemPrompt.trim();
    const recent = historySource.slice(-20).map(m => ({
      role: m.type === 'user' ? 'user' : 'assistant',
      content: m.content,
    }));
    return [
      ...(sys ? [{ role: 'system', content: sys }] : []),
      ...recent,
      { role: 'user', content: nextUserText },
    ];
  };

  const sendMessage = useCallback(
    async (rawContent: string, historyOverride?: Message[]) => {
      const content = rawContent.trim();
      if (!content || isGenerating) return;

      const baseHistory = historyOverride ?? messages;
      const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const userMsg: Message = { id: `${Date.now()}`, type: 'user', content, timestamp: now };
      const modelTag = resolveModelTag();
      const aiMsgId = `${Date.now() + 1}`;
      const aiPlaceholder: Message = {
        id: aiMsgId,
        type: 'ai',
        content: '',
        timestamp: now,
        model: modelTag,
        isGenerating: true,
      };

      setMessages([...baseHistory, userMsg, aiPlaceholder]);
      setInputValue('');
      if (textareaRef.current) textareaRef.current.style.height = 'auto';

      setIsGenerating(true);
      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const res = await fetch(`${SERVER_URL}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: buildHistory(baseHistory, content),
            model: modelTag,
            temperature: settings.temperature,
            stream: true,
            ollamaUrl: settings.ollamaUrl,
          }),
          signal: controller.signal,
        });

        if (!res.ok) {
          const errBody = await res
            .json()
            .catch(async () => ({ error: await res.text().catch(() => `HTTP ${res.status}`) }));
          const apiErr: any = new Error(errBody.error || `Request failed (${res.status})`);
          apiErr.code = errBody.code;
          apiErr.requestedModel = errBody.requestedModel || modelTag;
          apiErr.availableModels = errBody.availableModels || [];
          throw apiErr;
        }

        if (!res.body) throw new Error('Response body is empty');
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let fullContent = '';
        let sseBuffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
          const lines = sseBuffer.split('\n');
          sseBuffer = lines.pop() ?? '';
          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            if (line === 'data: [DONE]') break;
            try {
              const json = JSON.parse(line.slice(6));
              if (json.error) throw new Error(json.error);
              const delta = json.message?.content || json.response || '';
              if (delta) {
                fullContent += delta;
                const displayContent = cleanAssistantContent(fullContent);
                setMessages(prev =>
                  prev.map(m => (m.id === aiMsgId ? { ...m, content: displayContent } : m))
                );
              }
              if (json.done) break;
            } catch (parseErr: any) {
              if (parseErr?.message && !parseErr.message.includes('JSON')) throw parseErr;
            }
          }
        }

        const finalContent = cleanAssistantContent(fullContent);
        setMessages(prev =>
          prev.map(m =>
            m.id === aiMsgId
              ? { ...m, content: finalContent || '[Empty response from model]', isGenerating: false }
              : m
          )
        );
      } catch (err: any) {
        if (err.name === 'AbortError') {
          setMessages(prev =>
            prev.map(m =>
              m.id === aiMsgId
                ? { ...m, content: m.content || '[Generation stopped]', isGenerating: false }
                : m
            )
          );
        } else {
          let errMessage = err.message || 'Failed to connect to backend.';
          if (err.code === 'NO_MODELS_INSTALLED' || err.code === 'MODEL_NOT_FOUND') {
            const installed =
              Array.isArray(err.availableModels) && err.availableModels.length > 0
                ? `\n\nInstalled models: ${err.availableModels.join(', ')}`
                : '';
            errMessage = `Model \`${err.requestedModel}\` is not installed in Ollama.${installed}\n\nOpen **Settings → Models** to pull it, or run:\n\`\`\`bash\nollama pull ${err.requestedModel}\n\`\`\``;
          } else if (err.code === 'OLLAMA_UNREACHABLE' || err.message?.includes('Failed to fetch')) {
            errMessage = `Cannot reach the local backend or Ollama.\n\nMake sure both are running:\n\`\`\`bash\nollama serve\n./start.sh\n\`\`\``;
          }
          setMessages(prev =>
            prev.map(m =>
              m.id === aiMsgId ? { ...m, content: errMessage, isGenerating: false, isError: true } : m
            )
          );
        }
      } finally {
        setIsGenerating(false);
        abortControllerRef.current = null;
      }
    },
    [isGenerating, messages, resolveModelTag, settings]
  );

  const handleEditUserMessage = (messageId: string, newContent: string) => {
    const idx = messages.findIndex(m => m.id === messageId);
    if (idx === -1) return;
    sendMessage(newContent, messages.slice(0, idx));
  };

  const handleRegenerate = (aiMessageId: string) => {
    const idx = messages.findIndex(m => m.id === aiMessageId);
    if (idx === -1) return;
    let userIdx = idx - 1;
    while (userIdx >= 0 && messages[userIdx].type !== 'user') userIdx--;
    if (userIdx >= 0) {
      sendMessage(messages[userIdx].content, messages.slice(0, userIdx));
    }
  };

  const handleDeleteMessage = (id: string) => {
    setMessages(prev => prev.filter(m => m.id !== id));
  };

  const handleClearChat = () => {
    if (isGenerating) handleStopGeneration();
    setMessages([]);
    setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage(inputValue);
    }
  };

  return (
    <div
      className={`min-h-screen flex flex-col transition-colors ${
        isDark ? 'bg-[#0b0c10] text-gray-100' : 'bg-[#f7f7f9] text-gray-900'
      }`}
    >
      {/* Subtle ambient accent */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div
          className={`absolute -top-32 left-1/2 -translate-x-1/2 w-[640px] h-[340px] rounded-full blur-[130px] ${
            isDark ? 'bg-red-600/10' : 'bg-red-500/10'
          }`}
        />
      </div>

      <Header
        isDark={isDark}
        onToggleTheme={() =>
          setSettings(s => ({ ...s, theme: s.theme === 'dark' ? 'light' : 'dark' }))
        }
        onOpenSettings={() => setShowSettings(true)}
        onNewChat={handleClearChat}
        models={models}
        activeModel={activeModel}
        onSelectModel={setActiveModel}
        onRefreshModels={handleConnectOllama}
        isRefreshingModels={isOllamaConnecting}
        ollamaConnected={ollamaConnected}
        hasMessages={messages.length > 0}
      />

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex flex-col max-w-3xl w-full mx-auto px-4">
        {messages.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-12 text-center animate-fadeInUp">
            <BrandLogo size={68} className="mb-5 shadow-xl shadow-red-600/20 ring-1 ring-red-500/30" />
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight mb-2">
              How can I help you today?
            </h1>
            <p className={`text-sm mb-8 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
              Local AI Chat · Crafted by <span className="text-red-400 font-medium">Shishir</span>
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-2xl text-left">
              {STARTER_PROMPTS.map(item => (
                <button
                  key={item.title}
                  onClick={() => sendMessage(item.prompt)}
                  className={`p-4 rounded-2xl border transition-all text-left group ${
                    isDark
                      ? 'bg-[#13161f]/90 hover:bg-[#191d29] border-white/10 hover:border-red-500/35'
                      : 'bg-white hover:bg-gray-50 border-gray-200 hover:border-red-300 shadow-sm'
                  }`}
                >
                  <p className="text-sm font-medium mb-1 group-hover:text-red-400 transition-colors">
                    {item.title}
                  </p>
                  <p className={`text-xs line-clamp-2 ${isDark ? 'text-gray-400' : 'text-gray-600'}`}>
                    {item.prompt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="flex-1 py-6 space-y-6">
            {messages.map((msg, idx) => (
              <MessageItem
                key={msg.id}
                message={msg}
                isDark={isDark}
                isLastGenerating={isGenerating && idx === messages.length - 1 && msg.type === 'ai'}
                onCopy={() => {}}
                onEdit={newText => handleEditUserMessage(msg.id, newText)}
                onDelete={() => handleDeleteMessage(msg.id)}
                onRegenerate={() => handleRegenerate(msg.id)}
                onPreviewHtml={html => {
                  setPreviewHtml(html);
                  setShowPreview(true);
                }}
                onOpenSettings={() => setShowSettings(true)}
              />
            ))}
            <div ref={messagesEndRef} />
          </div>
        )}

        {/* Sticky Composer */}
        <div
          className={`sticky bottom-0 pb-4 pt-2 ${
            isDark
              ? 'bg-gradient-to-t from-[#0b0c10] via-[#0b0c10]/95 to-transparent'
              : 'bg-gradient-to-t from-[#f7f7f9] via-[#f7f7f9]/95 to-transparent'
          }`}
        >
          <div
            className={`input-glow rounded-2xl border transition-all ${
              isDark
                ? 'bg-[#141720] border-white/15 shadow-lg shadow-black/30'
                : 'bg-white border-gray-200 shadow-md shadow-gray-200/60'
            }`}
          >
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={e => setInputValue(e.target.value)}
              onKeyDown={handleKeyDown}
              autoFocus
              placeholder={isGenerating ? 'Generating response... (type next message or click Stop)' : 'Message wildGPT... (Enter to send, Shift+Enter for new line)'}
              rows={1}
              onInput={e => {
                const el = e.currentTarget;
                el.style.height = 'auto';
                el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
              }}
              className="w-full bg-transparent px-4 pt-3.5 pb-2 text-sm outline-none resize-none min-h-[48px] max-h-[200px] placeholder:opacity-45"
            />
            <div className="flex items-center justify-between px-3 pb-2.5">
              <span className="text-[11px] opacity-50 pl-1">
                {ollamaConnected ? `Connected · ${resolveModelTag()}` : 'Ollama offline — check Settings'}
              </span>
              <div className="flex items-center gap-2">
                {isGenerating ? (
                  <button
                    onClick={handleStopGeneration}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 text-red-400 text-xs font-medium transition-colors"
                  >
                    <Square size={12} fill="currentColor" /> Stop
                  </button>
                ) : (
                  <button
                    onClick={() => sendMessage(inputValue)}
                    disabled={!inputValue.trim()}
                    className="p-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-35 disabled:hover:bg-red-600 text-white transition-all btn-press"
                    title="Send message"
                  >
                    <Send size={16} />
                  </button>
                )}
              </div>
            </div>
          </div>

          <p className={`mt-2 text-center text-[11px] ${isDark ? 'text-gray-500' : 'text-gray-500'}`}>
            wildGPT · Crafted by <span className="text-red-400 font-medium">Shishir</span> · Powered by local Ollama
          </p>
        </div>
      </main>

      <SettingsModal
        isOpen={showSettings}
        onClose={() => setShowSettings(false)}
        isDark={isDark}
        settings={settings}
        onSettingsChange={setSettings}
        models={models}
        activeModel={activeModel}
        onSelectModel={setActiveModel}
        onAddCustomModel={handleAddCustomModel}
        onRemoveCustomModel={handleRemoveCustomModel}
        onConnectOllama={handleConnectOllama}
        isOllamaConnecting={isOllamaConnecting}
        ollamaConnected={ollamaConnected}
        messages={messages}
        onImportMessages={imported => setMessages(sanitizeMessages(imported))}
        onClearChat={handleClearChat}
      />

      <LivePreviewModal
        code={previewHtml}
        isOpen={showPreview}
        onClose={() => setShowPreview(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ChatErrorBoundary>
      <ChatApp />
    </ChatErrorBoundary>
  );
}
