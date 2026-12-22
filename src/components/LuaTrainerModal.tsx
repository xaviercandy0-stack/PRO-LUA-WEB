import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, Play, Send, X } from 'lucide-react';
import { renderLuaLine } from '../utils/luaHighlight';

type Lang = 'en' | 'es';
type EngineMode = 'cloud' | 'local';
type LocalState = 'idle' | 'loading' | 'ready' | 'error';

interface ChatMessage {
  id: number;
  role: 'user' | 'assistant';
  text: string;
}

interface LessonDef {
  id: number;
  label: Record<Lang, string>;
  prompt: Record<Lang, string>;
}

const LESSONS: LessonDef[] = [
  {
    id: 1,
    label: { en: '1. First Words', es: '1. Primer paso' },
    prompt: {
      en: 'I am completely new to coding. Explain naturally what Lua actually is, what people use it for in real life (games, tools, etc.), show my very first print line with what it outputs, and give me one quick thing to try.',
      es: 'Recién empiezo desde cero. Explícame normal qué es Lua, para qué sirve de verdad y dónde se usa, enséñame mi primera línea con print diciendo qué hace y qué sale, y déjame una prueba corta.',
    },
  },
  {
    id: 2,
    label: { en: '2. Variables', es: '2. Variables' },
    prompt: {
      en: 'Explain variables in Lua like a real dev: what they do, why we need them, and real moments where you use them (like health, coins, names), then show a tiny example and one quick thing to change.',
      es: 'Explícame las variables en Lua como un programador real: qué hacen, para qué sirven y en qué ocasiones se usan (vida, monedas, nombres), pon un ejemplo corto y dime algo fácil para probar.',
    },
  },
  {
    id: 3,
    label: { en: '3. Decisions', es: '3. Decisiones' },
    prompt: {
      en: 'Explain if / else in Lua naturally: what it does, what problem it solves, and real situations when you use it in a program or game, plus a tiny runnable example and one small tweak for me to try.',
      es: 'Explícame if / else en Lua normal: qué hace, para qué sirve y en qué ocasiones reales se usa en un juego o programa, muestra un ejemplo corto y déjame un reto pequeño.',
    },
  },
  {
    id: 4,
    label: { en: '4. Loops', es: '4. Bucles' },
    prompt: {
      en: 'Explain for loops in Lua naturally: what they actually do, when they save you time in real projects, a short example with its output, and one tiny task to practice.',
      es: 'Explícame los bucles for en Lua de forma natural: qué hacen, para qué sirven y cuándo conviene usarlos en lugar de repetir código, pon un ejemplo corto con su resultado y una práctica rápida.',
    },
  },
  {
    id: 5,
    label: { en: '5. Functions', es: '5. Funciones' },
    prompt: {
      en: 'Explain functions in Lua plainly: what they do, why real programmers use them, and concrete situations where you would create one, with a short example and one small exercise.',
      es: 'Explícame las funciones en Lua sin rodeos: qué hacen, para qué sirven y en qué momentos reales se crean, muestra un ejemplo corto y déjame un ejercicio pequeño.',
    },
  },
  {
    id: 6,
    label: { en: '6. Tables', es: '6. Tablas' },
    prompt: {
      en: 'Explain tables in Lua plainly: what they are, why they are everywhere in Lua, and real examples of when to use them (inventories, menus, settings), with one tiny snippet and a quick try.',
      es: 'Explícame las tablas en Lua claro y normal: qué son, para qué sirven y cuándo se usan de verdad (inventarios, menús, ajustes), con un ejemplo corto y una prueba rápida.',
    },
  },
];

// Safe JSX inline renderer for **bold** and `code` spans (no innerHTML / dangerouslySetInnerHTML)
function renderInlineText(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={i}
          className="border border-white/10 bg-[#181a20] px-1 py-0.5 text-[#a7f3d0]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

function LuaSnippetBlock({
  content,
  showCursor,
  lang,
  onRunInEditor,
}: {
  content: string;
  showCursor: boolean;
  lang: Lang;
  onRunInEditor?: (code: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const lines = content.split('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked
    }
  };

  return (
    <div className="overflow-hidden border border-white/10 bg-[#0b0c0f]">
      <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#16181d] px-3 py-1.5 text-[10px] text-[#a1a1aa]">
        <span className="font-mono tracking-wider text-[#34d399]/90">Lua</span>
        <div className="flex items-center gap-3">
          {onRunInEditor && !showCursor && content.trim().length > 0 && (
            <button
              type="button"
              onClick={() => onRunInEditor(content)}
              className="flex items-center gap-1 font-mono text-[10px] text-[#34d399]/90 transition-colors hover:text-[#6ee7b7] cursor-pointer"
            >
              <Play className="h-3 w-3" aria-hidden="true" />
              <span>{lang === 'es' ? 'Probar' : 'Try'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 font-mono text-[10px] text-[#a1a1aa] transition-colors hover:text-[#34d399] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3 w-3 text-[#34d399]" aria-hidden="true" />
                <span className="text-[#34d399]">{lang === 'es' ? 'Copiado' : 'Copied'}</span>
              </>
            ) : (
              <>
                <Copy className="h-3 w-3" aria-hidden="true" />
                <span>{lang === 'es' ? 'Copiar' : 'Copy'}</span>
              </>
            )}
          </button>
        </div>
      </div>
      <pre className="nexo-scroll overflow-x-auto px-3.5 py-2.5 text-[12px] leading-[1.65]">
        <code>
          {lines.map((line, lIdx) => (
            <div key={lIdx} className="whitespace-pre">
              {line.length > 0 ? renderLuaLine(line, lIdx) : ' '}
              {showCursor && lIdx === lines.length - 1 && (
                <span className="nexo-cursor ml-0.5 inline-block h-[1em] w-[0.5em] translate-y-[0.15em] bg-[#34d399]" />
              )}
            </div>
          ))}
        </code>
      </pre>
    </div>
  );
}

// Safe JSX block renderer separating fenced ```lua code blocks from prose
function renderAssistantContent(
  text: string,
  isStreaming: boolean,
  lang: Lang,
  onRunInEditor?: (code: string) => void,
) {
  const blocks: { type: 'text' | 'code'; content: string }[] = [];
  const regex = /```(?:lua)?\s*\n?([\s\S]*?)```/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({ type: 'text', content: text.slice(lastIndex, match.index) });
    }
    blocks.push({ type: 'code', content: match[1].replace(/\n$/, '') });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    const tail = text.slice(lastIndex);
    const openFence = tail.match(/```(?:lua)?\s*\n?([\s\S]*)$/i);
    if (openFence && openFence.index !== undefined) {
      const before = tail.slice(0, openFence.index);
      if (before) blocks.push({ type: 'text', content: before });
      blocks.push({ type: 'code', content: openFence[1] });
    } else {
      blocks.push({ type: 'text', content: tail });
    }
  }

  return (
    <div className="space-y-3">
      {blocks.map((block, bIdx) => {
        const isLastBlock = bIdx === blocks.length - 1;
        if (block.type === 'code') {
          return (
            <LuaSnippetBlock
              key={bIdx}
              content={block.content}
              showCursor={isStreaming && isLastBlock}
              lang={lang}
              onRunInEditor={onRunInEditor}
            />
          );
        }

        const lines = block.content.split('\n');
        return (
          <div key={bIdx} className="font-sans space-y-1.5 text-[13.5px] leading-relaxed text-[#e4e4e7]">
            {lines.map((rawLine, lIdx) => {
              const trimmed = rawLine.trim();
              if (!trimmed) return null;
              const isBullet = /^[-*]\s+/.test(trimmed);
              const cleanLine = isBullet ? trimmed.replace(/^[-*]\s+/, '') : trimmed;
              const showCursor = isStreaming && isLastBlock && lIdx === lines.length - 1;

              return (
                <p key={lIdx} className={isBullet ? 'relative pl-4' : ''}>
                  {isBullet && (
                    <span className="absolute left-1 top-0 text-[#34d399]" aria-hidden="true">
                      -
                    </span>
                  )}
                  {renderInlineText(cleanLine)}
                  {showCursor && (
                    <span className="nexo-cursor ml-1 inline-block h-[1em] w-[0.5em] translate-y-[0.15em] bg-[#34d399]" />
                  )}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

interface WorkerMessageOut {
  type: 'status' | 'progress' | 'ready' | 'delta' | 'done' | 'error';
  message?: string;
  progress?: number;
  file?: string;
  device?: 'webgpu' | 'wasm';
  text?: string;
  error?: string;
}

interface LuaTrainerModalProps {
  open: boolean;
  lang: Lang;
  onLangChange: (next: Lang) => void;
  onRunInEditor?: (code: string) => void;
  injectedPrompt?: { prompt: string; nonce: number } | null;
  onClose: () => void;
}

export function LuaTrainerModal({
  open,
  lang,
  onLangChange,
  onRunInEditor,
  injectedPrompt,
  onClose,
}: LuaTrainerModalProps) {
  const [engine, setEngine] = useState<EngineMode>('cloud');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeLesson, setActiveLesson] = useState<number>(1);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Local AI model state
  const [localState, setLocalState] = useState<LocalState>('idle');
  const [localProgress, setLocalProgress] = useState<number>(0);
  const [localStatusText, setLocalStatusText] = useState<string>('');
  const [localDevice, setLocalDevice] = useState<'webgpu' | 'wasm' | null>(null);

  const nextIdRef = useRef(1);
  const startedRef = useRef(false);
  const lastInjectedNonceRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const localAssistantIdRef = useRef<number | null>(null);
  const localAccumRef = useRef<string>('');
  const pendingLocalPromptRef = useRef<{
    text: string;
    lang: Lang;
    history: ChatMessage[];
  } | null>(null);
  const scrollEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, error, localProgress]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const sendToCloudTrainer = useCallback(
    async (userText: string, targetLang: Lang, historyOverride?: ChatMessage[]) => {
      const trimmed = userText.trim();
      if (!trimmed) return;

      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;

      setError(null);
      setStreaming(true);

      const baseHistory = historyOverride ?? messages;
      const userMsg: ChatMessage = {
        id: nextIdRef.current++,
        role: 'user',
        text: trimmed,
      };
      const assistantId = nextIdRef.current++;
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
      };

      const requestMessages = [...baseHistory, userMsg].map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages([...baseHistory, userMsg, assistantMsg]);

      try {
        const response = await fetch('/api/trainer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lang: targetLang,
            messages: requestMessages,
          }),
          signal: abortController.signal,
        });

        if (!response.ok) {
          let errText =
            targetLang === 'es'
              ? 'No se pudo conectar con el entrenador.'
              : 'Could not connect to the trainer.';
          try {
            const payload = (await response.json()) as { error?: string };
            if (payload.error) errText = payload.error;
          } catch {
            // Keep default message
          }
          setMessages((prev) => prev.filter((m) => m.id !== assistantId));
          setError(errText);
          setStreaming(false);
          return;
        }

        if (!response.body) {
          setMessages((prev) => prev.filter((m) => m.id !== assistantId));
          setError('El servidor no devolvió una respuesta válida.');
          setStreaming(false);
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let accumulated = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const events = buffer.split('\n\n');
          buffer = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            try {
              const evt = JSON.parse(jsonStr) as {
                type: 'delta' | 'done' | 'error';
                text?: string;
                error?: string;
              };

              if (evt.type === 'delta' && evt.text) {
                accumulated += evt.text;
                const snapshot = accumulated;
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, text: snapshot } : m)),
                );
              } else if (evt.type === 'error') {
                setError(evt.error || 'Error del entrenador de IA.');
                if (!accumulated) {
                  setMessages((prev) => prev.filter((m) => m.id !== assistantId));
                }
              }
            } catch {
              // Skip malformed chunk
            }
          }
        }
      } catch (err) {
        if ((err as { name?: string })?.name !== 'AbortError') {
          setMessages((prev) => prev.filter((m) => m.id !== assistantId));
          setError(
            targetLang === 'es'
              ? 'Error de red al conectar con el entrenador.'
              : 'Network error connecting to the trainer.',
          );
        }
      } finally {
        setStreaming(false);
        inputRef.current?.focus();
      }
    },
    [messages],
  );

  const ensureLocalWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL('../workers/localAiWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent<WorkerMessageOut>) => {
      const data = event.data;
      if (!data) return;

      if (data.type === 'status' && data.message) {
        setLocalStatusText(data.message);
      } else if (data.type === 'progress' && typeof data.progress === 'number') {
        setLocalState('loading');
        setLocalProgress(data.progress);
        if (data.file) {
          setLocalStatusText(data.file);
        }
      } else if (data.type === 'ready') {
        setLocalState('ready');
        setLocalProgress(100);
        setLocalDevice(data.device ?? 'wasm');
        setLocalStatusText('');

        const pending = pendingLocalPromptRef.current;
        if (pending) {
          pendingLocalPromptRef.current = null;
          const userMsg: ChatMessage = {
            id: nextIdRef.current++,
            role: 'user',
            text: pending.text,
          };
          const assistantId = nextIdRef.current++;
          localAssistantIdRef.current = assistantId;
          localAccumRef.current = '';
          const assistantMsg: ChatMessage = {
            id: assistantId,
            role: 'assistant',
            text: '',
          };
          const nextHistory = [...pending.history, userMsg];
          setMessages([...nextHistory, assistantMsg]);
          setStreaming(true);
          setError(null);
          worker.postMessage({
            type: 'generate',
            lang: pending.lang,
            messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          });
        }
      } else if (data.type === 'delta' && data.text) {
        const targetId = localAssistantIdRef.current;
        if (targetId === null) return;
        localAccumRef.current += data.text;
        const snapshot = localAccumRef.current;
        setMessages((prev) =>
          prev.map((m) => (m.id === targetId ? { ...m, text: snapshot } : m)),
        );
      } else if (data.type === 'done') {
        localAssistantIdRef.current = null;
        setStreaming(false);
        inputRef.current?.focus();
      } else if (data.type === 'error') {
        const msg = data.error || 'Error en la IA local.';
        setError(msg);
        setStreaming(false);
        setLocalState((prev) => (prev === 'ready' ? prev : 'error'));
        const targetId = localAssistantIdRef.current;
        if (targetId !== null && !localAccumRef.current) {
          setMessages((prev) => prev.filter((m) => m.id !== targetId));
        }
        localAssistantIdRef.current = null;
      }
    });

    worker.addEventListener('error', (err) => {
      setLocalState('error');
      setStreaming(false);
      setError(err.message || 'No se pudo iniciar el hilo de IA local.');
    });

    workerRef.current = worker;
    return worker;
  }, [localState]);

  const sendToLocalTrainer = useCallback(
    (userText: string, targetLang: Lang, historyOverride?: ChatMessage[]) => {
      const trimmed = userText.trim();
      if (!trimmed) return;

      const worker = ensureLocalWorker();
      const baseHistory = historyOverride ?? messages;
      setError(null);

      if (localState !== 'ready') {
        setLocalState('loading');
        setLocalStatusText(
          targetLang === 'es'
            ? 'Preparando modelo local Qwen2.5-Coder 0.5B...'
            : 'Preparing local Qwen2.5-Coder 0.5B model...',
        );
        pendingLocalPromptRef.current = {
          text: trimmed,
          lang: targetLang,
          history: baseHistory,
        };
        worker.postMessage({ type: 'load' });
        return;
      }

      const userMsg: ChatMessage = {
        id: nextIdRef.current++,
        role: 'user',
        text: trimmed,
      };
      const assistantId = nextIdRef.current++;
      localAssistantIdRef.current = assistantId;
      localAccumRef.current = '';
      const assistantMsg: ChatMessage = {
        id: assistantId,
        role: 'assistant',
        text: '',
      };

      const nextHistory = [...baseHistory, userMsg];
      setMessages([...nextHistory, assistantMsg]);
      setStreaming(true);

      worker.postMessage({
        type: 'generate',
        lang: targetLang,
        messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
      });
    },
    [ensureLocalWorker, localState, messages],
  );

  const sendToTrainer = useCallback(
    (userText: string, targetLang: Lang, historyOverride?: ChatMessage[]) => {
      if (engine === 'local') {
        sendToLocalTrainer(userText, targetLang, historyOverride);
      } else {
        void sendToCloudTrainer(userText, targetLang, historyOverride);
      }
    },
    [engine, sendToCloudTrainer, sendToLocalTrainer],
  );

  // Handle error-explanation requests forwarded directly from the Editor
  useEffect(() => {
    if (!open || !injectedPrompt) return;
    if (lastInjectedNonceRef.current === injectedPrompt.nonce) return;
    lastInjectedNonceRef.current = injectedPrompt.nonce;
    startedRef.current = true;
    sendToTrainer(injectedPrompt.prompt, lang);
  }, [open, injectedPrompt, lang, sendToTrainer]);

  // Automatically kick off Lesson 1 when opened for the first time
  useEffect(() => {
    if (open && !startedRef.current && !injectedPrompt) {
      startedRef.current = true;
      const firstLesson = LESSONS[0];
      void sendToCloudTrainer(firstLesson.prompt[lang], lang, []);
    }
  }, [open, lang, injectedPrompt, sendToCloudTrainer]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      workerRef.current?.terminate();
      workerRef.current = null;
    };
  }, []);

  if (!open) return null;

  const handleEngineSwitch = (nextEngine: EngineMode) => {
    if (nextEngine === engine || streaming) return;
    setError(null);
    setEngine(nextEngine);
    const lesson = LESSONS.find((l) => l.id === activeLesson) ?? LESSONS[0];
    setMessages([]);

    if (nextEngine === 'local') {
      sendToLocalTrainer(lesson.prompt[lang], lang, []);
    } else {
      pendingLocalPromptRef.current = null;
      workerRef.current?.postMessage({ type: 'stop' });
      void sendToCloudTrainer(lesson.prompt[lang], lang, []);
    }
  };

  const handleLessonClick = (lesson: LessonDef) => {
    if (streaming || localState === 'loading') return;
    setActiveLesson(lesson.id);
    sendToTrainer(lesson.prompt[lang], lang);
  };

  const handleLangSwitch = (nextLang: Lang) => {
    if (nextLang === lang || streaming || localState === 'loading') return;
    onLangChange(nextLang);
    const lesson = LESSONS.find((l) => l.id === activeLesson) ?? LESSONS[0];
    setMessages([]);
    if (engine === 'local') {
      sendToLocalTrainer(lesson.prompt[nextLang], nextLang, []);
    } else {
      void sendToCloudTrainer(lesson.prompt[nextLang], nextLang, []);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || streaming || localState === 'loading') return;
    const text = input;
    setInput('');
    sendToTrainer(text, lang);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const isBusy = streaming || (engine === 'local' && localState === 'loading');

  return (
    <div className="prolua-backdrop fixed inset-0 z-30 flex items-center justify-center bg-black/84 p-4 sm:p-8">
      <section
        aria-label="PRO LUA AI Trainer"
        className="prolua-modal relative font-mono flex h-[min(86vh,760px)] w-full max-w-4xl flex-col border border-white/15 bg-[#0e0f12] shadow-[0_28px_90px_rgba(0,0,0,0.9),0_0_48px_rgba(16,185,129,0.08)]"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -left-px -top-px h-3.5 w-3.5 border-l border-t border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -right-px -top-px h-3.5 w-3.5 border-r border-t border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3.5 w-3.5 border-b border-l border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3.5 w-3.5 border-b border-r border-[#34d399]/80" />

        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-gradient-to-b from-[#16181d] to-[#131519] px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xs font-semibold tracking-[0.26em] text-[#34d399] whitespace-nowrap shrink-0">
              PRO LUA
            </span>
            <span className="text-[#34d399]/35" aria-hidden="true">
              /
            </span>
            <span className="font-sans truncate text-xs font-medium text-[#f4f4f5]">
              {engine === 'local'
                ? `Local Qwen 0.5B${localDevice ? ` · ${localDevice.toUpperCase()}` : ''}`
                : lang === 'es'
                  ? 'Entrenador IA de Lua'
                  : 'Lua AI Trainer'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Engine toggle: Cloud vs Local in-browser AI */}
            <div className="prolua-chamfer-sm flex border border-white/12 bg-[#0a0b0d] p-0.5">
              <button
                type="button"
                disabled={streaming}
                onClick={() => handleEngineSwitch('cloud')}
                className={`px-2.5 py-1 text-[10px] font-semibold tracking-wider transition-all duration-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  engine === 'cloud'
                    ? 'bg-gradient-to-r from-[#34d399] to-[#10b981] text-[#03150e]'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                {lang === 'es' ? 'NUBE' : 'CLOUD'}
              </button>
              <button
                type="button"
                disabled={streaming}
                onClick={() => handleEngineSwitch('local')}
                className={`px-2.5 py-1 text-[10px] font-semibold tracking-wider transition-all duration-200 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 ${
                  engine === 'local'
                    ? 'bg-gradient-to-r from-[#34d399] to-[#10b981] text-[#03150e]'
                    : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                LOCAL
              </button>
            </div>

            {/* Language toggle */}
            <div className="prolua-chamfer-sm flex border border-white/12 bg-[#0a0b0d] p-0.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleLangSwitch('en')}
                className={`px-2.5 py-1 text-[10px] font-semibold tracking-wider transition-all duration-200 cursor-pointer disabled:opacity-50 ${
                  lang === 'en' ? 'bg-[#f4f4f5] text-[#03150e]' : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => handleLangSwitch('es')}
                className={`px-2.5 py-1 text-[10px] font-semibold tracking-wider transition-all duration-200 cursor-pointer disabled:opacity-50 ${
                  lang === 'es' ? 'bg-[#f4f4f5] text-[#03150e]' : 'text-[#a1a1aa] hover:text-white'
                }`}
              >
                ES
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label={lang === 'es' ? 'Cerrar entrenador' : 'Close trainer'}
              className="prolua-btn-ghost prolua-chamfer-sm p-1.5 text-[#a1a1aa] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Lesson path strip */}
        <nav
          aria-label={lang === 'es' ? 'Lecciones de Lua' : 'Lua lessons'}
          className="nexo-scroll flex items-center gap-2 overflow-x-auto border-b border-white/[0.08] bg-[#111216] px-4 py-2.5"
        >
          {LESSONS.map((lesson) => {
            const active = activeLesson === lesson.id;
            return (
              <button
                key={lesson.id}
                type="button"
                disabled={isBusy}
                onClick={() => handleLessonClick(lesson)}
                className={`prolua-btn prolua-chamfer-sm px-3 py-1.5 font-sans text-[11px] font-medium transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'border border-[#34d399]/60 bg-[#34d399]/10 text-[#34d399] shadow-[0_0_16px_rgba(16,185,129,0.12)]'
                    : 'border border-white/[0.08] bg-[#14161a]/70 text-[#a1a1aa] hover:-translate-y-[1px] hover:border-white/25 hover:text-white'
                }`}
              >
                {lesson.label[lang]}
              </button>
            );
          })}
        </nav>

        {/* Messages area */}
        <div className="nexo-scroll flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* Local model download progress bar */}
          {engine === 'local' && localState === 'loading' && (
            <div className="border border-white/15 bg-[#131519] px-4 py-3.5 text-xs">
              <div className="flex items-baseline justify-between gap-4">
                <span className="text-[#f4f4f5]">
                  {lang === 'es'
                    ? 'Descargando IA local en tu navegador (se guarda en caché)...'
                    : 'Downloading local AI into your browser (cached for reuse)...'}
                </span>
                <span className="tabular-nums text-[#34d399]">{localProgress}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full bg-[#1c1f24]">
                <div
                  className="h-full bg-[#34d399] transition-all duration-150"
                  style={{ width: `${Math.max(localProgress, 4)}%` }}
                />
              </div>
              {localStatusText && (
                <p className="mt-1.5 truncate text-[10px] text-[#71717a]">{localStatusText}</p>
              )}
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isLast = msg.id === messages[messages.length - 1]?.id;
            return (
              <div
                key={msg.id}
                className={`prolua-msg-in flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <span className="mb-1 text-[10px] tracking-wider text-[#71717a]">
                  {isUser
                    ? lang === 'es'
                      ? 'TÚ'
                      : 'YOU'
                    : engine === 'local'
                      ? 'LOCAL AI'
                      : 'TRAINER'}
                </span>

                {isUser ? (
                  <div className="font-sans max-w-[85%] border border-[#f4f4f5]/20 bg-gradient-to-b from-[#1c1f24] to-[#16181d] px-4 py-2.5 text-[13.5px] leading-relaxed whitespace-pre-wrap text-[#f4f4f5]">
                    {msg.text}
                  </div>
                ) : (
                  <div className="w-full max-w-[96%] border border-white/10 border-t-[#34d399]/45 bg-gradient-to-b from-[#131519] to-[#111216] px-4 py-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
                    {msg.text ? (
                      renderAssistantContent(msg.text, streaming && isLast, lang, onRunInEditor)
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-[#34d399]">
                        <span>{lang === 'es' ? 'Escribiendo' : 'Typing'}</span>
                        <span className="nexo-cursor inline-block h-3.5 w-2 bg-[#34d399]" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {error && (
            <div className="border border-red-400/50 bg-red-950/30 px-4 py-3 text-xs text-red-100">
              <div className="mb-1 font-display text-[10px] font-semibold tracking-widest text-red-300">
                {lang === 'es' ? 'AVISO' : 'NOTICE'}
              </div>
              {error}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input box */}
        <form
          onSubmit={handleSubmit}
          className="flex items-end gap-2.5 border-t border-white/12 bg-[#0a0b0d] px-4 py-3 transition-all duration-200 focus-within:border-[#34d399]/60 focus-within:shadow-[0_0_24px_rgba(16,185,129,0.08)]"
        >
          <span className="select-none pb-2 font-mono text-xs text-[#34d399]">&gt;</span>
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isBusy}
            placeholder={
              lang === 'es'
                ? 'Escribe tu pregunta o pega tu código Lua (Enter para enviar)...'
                : 'Type your question or paste your Lua code (Enter to send)...'
            }
            className="nexo-scroll font-sans max-h-28 min-h-[42px] flex-1 resize-none bg-transparent py-1 text-[13.5px] text-[#f4f4f5] placeholder-[#52525b] outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={isBusy || !input.trim()}
            className="prolua-btn prolua-btn-primary prolua-chamfer-sm flex items-center gap-1.5 px-4 py-2 text-xs font-semibold disabled:opacity-35 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Send className="h-3.5 w-3.5" />
            <span>{lang === 'es' ? 'Enviar' : 'Send'}</span>
          </button>
        </form>
      </section>
    </div>
  );
}
