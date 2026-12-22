import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, HelpCircle, Play, RotateCcw, Square, Trash2, X } from 'lucide-react';
import { renderLuaLine } from '../utils/luaHighlight';
import { LuaRunResult } from '../utils/runLua';
import type { DrawCommand } from '../workers/luaRunnerWorker';
import { RobloxPreviewCanvas, type RobloxSnapshot } from './RobloxPreviewCanvas';

const STARTER_LUA: Record<'en' | 'es', string> = {
  en: `-- Write standard Lua, LÖVE2D, or Roblox Luau code here
local name = "Developer"

for i = 1, 5 do
  print(name .. " · Step " .. i)
end`,
  es: `-- Escribe código Lua estándar, LÖVE2D o Roblox Luau aquí
local name = "Developer"

for i = 1, 5 do
  print(name .. " · Paso " .. i)
end`,
};

interface ColorRGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

interface WorkerMessageOut {
  type: 'result' | 'frame' | 'rbframe';
  runId: number;
  mode?: 'console' | 'canvas' | 'roblox';
  lines?: string[];
  commands?: DrawCommand[];
  snapshot?: RobloxSnapshot | null;
  bg?: ColorRGBA;
  error?: string | null;
  durationMs: number;
}

function rgbaCss(c: ColorRGBA): string {
  return `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${c.a})`;
}

function paintCanvas(
  canvas: HTMLCanvasElement,
  commands: DrawCommand[],
  bg: ColorRGBA,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = rgbaCss(bg);
  ctx.fillRect(0, 0, w, h);

  let colorCss = 'rgba(255, 255, 255, 1)';
  let lineWidth = 1;
  let fontSize = 14;
  ctx.fillStyle = colorCss;
  ctx.strokeStyle = colorCss;
  ctx.lineWidth = lineWidth;
  ctx.font = `${fontSize}px "IBM Plex Mono", monospace`;
  ctx.textBaseline = 'top';

  for (const cmd of commands) {
    switch (cmd.op) {
      case 'clear':
        ctx.fillStyle = rgbaCss(cmd);
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = colorCss;
        break;
      case 'color':
        colorCss = rgbaCss(cmd);
        ctx.fillStyle = colorCss;
        ctx.strokeStyle = colorCss;
        break;
      case 'lineWidth':
        lineWidth = cmd.w;
        ctx.lineWidth = lineWidth;
        break;
      case 'fontSize':
        fontSize = cmd.size;
        ctx.font = `${fontSize}px "IBM Plex Mono", monospace`;
        break;
      case 'rect': {
        const radius = Math.max(0, Math.min(cmd.rx || 0, Math.abs(cmd.w) / 2, Math.abs(cmd.h) / 2));
        ctx.beginPath();
        if (radius > 0 && typeof ctx.roundRect === 'function') {
          ctx.roundRect(cmd.x, cmd.y, cmd.w, cmd.h, radius);
        } else {
          ctx.rect(cmd.x, cmd.y, cmd.w, cmd.h);
        }
        if (cmd.mode === 'line') ctx.stroke();
        else ctx.fill();
        break;
      }
      case 'circle':
        ctx.beginPath();
        ctx.arc(cmd.x, cmd.y, Math.max(0, cmd.r), 0, Math.PI * 2);
        if (cmd.mode === 'line') ctx.stroke();
        else ctx.fill();
        break;
      case 'ellipse':
        ctx.beginPath();
        ctx.ellipse(cmd.x, cmd.y, Math.max(0, cmd.rx), Math.max(0, cmd.ry), 0, 0, Math.PI * 2);
        if (cmd.mode === 'line') ctx.stroke();
        else ctx.fill();
        break;
      case 'line':
        if (cmd.pts.length >= 4) {
          ctx.beginPath();
          ctx.moveTo(cmd.pts[0], cmd.pts[1]);
          for (let i = 2; i < cmd.pts.length - 1; i += 2) {
            ctx.lineTo(cmd.pts[i], cmd.pts[i + 1]);
          }
          ctx.stroke();
        }
        break;
      case 'polygon':
        if (cmd.pts.length >= 6) {
          ctx.beginPath();
          ctx.moveTo(cmd.pts[0], cmd.pts[1]);
          for (let i = 2; i < cmd.pts.length - 1; i += 2) {
            ctx.lineTo(cmd.pts[i], cmd.pts[i + 1]);
          }
          ctx.closePath();
          if (cmd.mode === 'line') ctx.stroke();
          else ctx.fill();
        }
        break;
      case 'points':
        for (let i = 0; i < cmd.pts.length - 1; i += 2) {
          ctx.fillRect(cmd.pts[i], cmd.pts[i + 1], Math.max(1, lineWidth), Math.max(1, lineWidth));
        }
        break;
      case 'text': {
        const align = cmd.align ?? 'left';
        let tx = cmd.x;
        if (cmd.limit !== undefined) {
          if (align === 'center') {
            ctx.textAlign = 'center';
            tx = cmd.x + cmd.limit / 2;
          } else if (align === 'right') {
            ctx.textAlign = 'right';
            tx = cmd.x + cmd.limit;
          } else {
            ctx.textAlign = 'left';
          }
        } else {
          ctx.textAlign = 'left';
        }
        const lines = cmd.text.split('\n');
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, tx, cmd.y + idx * fontSize * 1.25);
        });
        ctx.textAlign = 'left';
        break;
      }
      case 'push':
        ctx.save();
        break;
      case 'pop':
        ctx.restore();
        break;
      case 'translate':
        ctx.translate(cmd.x, cmd.y);
        break;
      case 'rotate':
        ctx.rotate(cmd.a);
        break;
      case 'scale':
        ctx.scale(cmd.sx, cmd.sy);
        break;
    }
  }

  ctx.restore();
}

interface LuaEditorModalProps {
  open: boolean;
  lang: 'en' | 'es';
  injectedCode?: { code: string; nonce: number } | null;
  onExplainError?: (prompt: string) => void;
  onClose: () => void;
}

function buildExplainErrorPrompt(code: string, error: string, lang: 'en' | 'es'): string {
  const lines = code.split('\n');
  const lineMatch = error.match(/(?:Line|Línea)\s+(\d+)/i);
  let excerpt = code;
  if (lines.length > 80) {
    if (lineMatch) {
      const target = Math.max(1, parseInt(lineMatch[1], 10));
      const start = Math.max(1, target - 18);
      const end = Math.min(lines.length, target + 18);
      excerpt = lines
        .slice(start - 1, end)
        .map((ln, idx) => `${start + idx}: ${ln}`)
        .join('\n');
    } else {
      excerpt = lines.slice(0, 60).join('\n') + '\n-- ...';
    }
  }

  if (lang === 'es') {
    return `Me salió este error ejecutando mi código Lua en el editor:\n\n\`${error}\`\n\n\`\`\`lua\n${excerpt}\n\`\`\`\n\nExplícame qué significa este error, por qué pasó y cómo arreglarlo de forma simple.`;
  }
  return `I got this error running my Lua code in the editor:\n\n\`${error}\`\n\n\`\`\`lua\n${excerpt}\n\`\`\`\n\nExplain what this error means, why it happened, and how to fix it simply.`;
}

export function LuaEditorModal({
  open,
  lang,
  injectedCode,
  onExplainError,
  onClose,
}: LuaEditorModalProps) {
  const isEs = lang === 'es';
  const [code, setCode] = useState<string>(STARTER_LUA[lang]);
  const [result, setResult] = useState<LuaRunResult>({
    lines: [],
    error: null,
    durationMs: 0,
  });
  const [outputMode, setOutputMode] = useState<'console' | 'canvas' | 'roblox'>('console');
  const [rbSnapshot, setRbSnapshot] = useState<RobloxSnapshot | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [cleared, setCleared] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  const workerRef = useRef<Worker | null>(null);
  const runIdRef = useRef<number>(0);
  const isEsRef = useRef<boolean>(isEs);
  isEsRef.current = isEs;
  const outputWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const lastInjectedNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!injectedCode) return;
    if (lastInjectedNonceRef.current === injectedCode.nonce) return;
    lastInjectedNonceRef.current = injectedCode.nonce;
    setCode(injectedCode.code);
  }, [injectedCode]);

  useEffect(() => {
    setCode((prev) => (prev === STARTER_LUA.en || prev === STARTER_LUA.es ? STARTER_LUA[lang] : prev));
  }, [lang]);

  const stopWorker = useCallback(() => {
    if (workerRef.current) {
      workerRef.current.postMessage({ type: 'stop' });
      workerRef.current.terminate();
      workerRef.current = null;
    }
    setRunning(false);
  }, []);

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;

    const worker = new Worker(new URL('../workers/luaRunnerWorker.ts', import.meta.url), {
      type: 'module',
    });

    worker.addEventListener('message', (event: MessageEvent<WorkerMessageOut>) => {
      const data = event.data;
      if (!data || data.runId !== runIdRef.current) return;

      if (data.type === 'frame') {
        setOutputMode('canvas');
        setRunning(true);
        if (canvasRef.current && data.commands && data.bg) {
          paintCanvas(canvasRef.current, data.commands, data.bg);
        }
        if (data.lines && data.lines.length > 0) {
          setResult({
            lines: data.lines,
            error: null,
            durationMs: data.durationMs,
          });
        }
        return;
      }

      if (data.type === 'rbframe') {
        setOutputMode('roblox');
        if (data.snapshot) setRbSnapshot(data.snapshot);
        if (data.lines) {
          setResult((prev) => ({
            ...prev,
            lines: data.lines ?? prev.lines,
            error: null,
          }));
        }
        return;
      }

      if (data.type === 'result') {
        setRunning(false);
        const mode = data.mode ?? 'console';
        setOutputMode(mode);
        if (mode === 'roblox' && data.snapshot) {
          setRbSnapshot(data.snapshot);
        }
        setResult({
          lines: data.lines ?? [],
          error: data.error ?? null,
          durationMs: data.durationMs,
        });
        if (mode === 'canvas' && canvasRef.current && data.commands && data.bg) {
          paintCanvas(canvasRef.current, data.commands, data.bg);
        }
      }
    });

    worker.addEventListener('error', (err) => {
      setRunning(false);
      setOutputMode('console');
      setResult({
        lines: [],
        error:
          err.message ||
          (isEsRef.current
            ? 'Error inesperado en el motor Lua.'
            : 'Unexpected error in the Lua engine.'),
        durationMs: 0,
      });
    });

    workerRef.current = worker;
    return worker;
  }, []);

  const executeCode = useCallback(
    (source: string) => {
      if (workerRef.current) {
        workerRef.current.terminate();
        workerRef.current = null;
      }
      const nextId = ++runIdRef.current;
      const rect = outputWrapRef.current?.getBoundingClientRect();
      const width = rect && rect.width > 120 ? Math.floor(rect.width) : 780;
      const height = rect && rect.height > 120 ? Math.floor(rect.height) : 280;

      if (canvasRef.current) {
        canvasRef.current.width = width;
        canvasRef.current.height = height;
      }

      setCleared(false);
      setRunning(true);
      setResult({ lines: [], error: null, durationMs: 0 });
      const worker = ensureWorker();
      worker.postMessage({ type: 'run', runId: nextId, code: source, width, height, lang });
    },
    [ensureWorker, lang],
  );

  // Real-time auto-execution (debounced so large scripts stay snappy)
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      executeCode(code);
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, open]);

  // Keep canvas resolution synced to container size
  useEffect(() => {
    if (!open) return;
    const syncCanvasSize = () => {
      const wrap = outputWrapRef.current;
      const canvas = canvasRef.current;
      if (!wrap || !canvas) return;
      const rect = wrap.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        workerRef.current?.postMessage({ type: 'resize', width: w, height: h });
      }
    };
    window.addEventListener('resize', syncCanvasSize);
    return () => window.removeEventListener('resize', syncCanvasSize);
  }, [open]);

  useEffect(() => {
    if (!open) {
      stopWorker();
    }
    return () => {
      stopWorker();
    };
  }, [open, stopWorker]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const handleRobloxClick = useCallback((id: number) => {
    workerRef.current?.postMessage({ type: 'rbclick', id });
  }, []);

  const handleCopyCode = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1600);
    } catch {
      // Clipboard blocked
    }
  }, [code]);

  const codeLines = useMemo(() => code.split('\n'), [code]);

  if (!open) return null;

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = ta.scrollTop;
      highlightRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = code.slice(0, start) + '  ' + code.slice(end);
      setCode(next);
      window.requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  const getCanvasCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const handleCanvasMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getCanvasCoords(e);
    const dx = pos.x - lastMouseRef.current.x;
    const dy = pos.y - lastMouseRef.current.y;
    lastMouseRef.current = pos;
    workerRef.current?.postMessage({ type: 'input', kind: 'mousemove', x: pos.x, y: pos.y, dx, dy });
  };

  const handleCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.focus();
    const pos = getCanvasCoords(e);
    lastMouseRef.current = pos;
    workerRef.current?.postMessage({
      type: 'input',
      kind: 'mousedown',
      x: pos.x,
      y: pos.y,
      button: e.button === 2 ? 2 : e.button === 1 ? 3 : 1,
    });
  };

  const handleCanvasUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pos = getCanvasCoords(e);
    workerRef.current?.postMessage({
      type: 'input',
      kind: 'mouseup',
      x: pos.x,
      y: pos.y,
      button: e.button === 2 ? 2 : e.button === 1 ? 3 : 1,
    });
  };

  const handleCanvasKey = (kind: 'keydown' | 'keyup') => (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (e.key === 'Escape') return;
    e.preventDefault();
    const keyMap: Record<string, string> = {
      ArrowUp: 'up',
      ArrowDown: 'down',
      ArrowLeft: 'left',
      ArrowRight: 'right',
      ' ': 'space',
      Enter: 'return',
    };
    const normalized = keyMap[e.key] ?? e.key.toLowerCase();
    workerRef.current?.postMessage({ type: 'input', kind, key: normalized });
  };

  const handleStop = () => {
    runIdRef.current += 1;
    stopWorker();
    setResult((prev) => ({
      ...prev,
      error: isEs ? 'Ejecución detenida manualmente.' : 'Execution stopped manually.',
    }));
  };

  const handleClearOutput = () => {
    setCleared(true);
    setRbSnapshot(null);
    setOutputMode('console');
    setResult({ lines: [], error: null, durationMs: 0 });
  };

  const handleReset = () => {
    setCode(STARTER_LUA[lang]);
  };

  return (
    <div className="prolua-backdrop fixed inset-0 z-30 flex items-center justify-center bg-black/86 p-4 sm:p-8">
      <section
        aria-label={isEs ? 'Editor de Lua en tiempo real' : 'Live Lua Editor'}
        className="prolua-modal relative font-mono flex h-[min(88vh,780px)] w-full max-w-4xl flex-col border border-white/15 bg-[#0e0f12] shadow-[0_28px_90px_rgba(0,0,0,0.9),0_0_48px_rgba(16,185,129,0.08)]"
      >
        <span aria-hidden="true" className="pointer-events-none absolute -left-px -top-px h-3.5 w-3.5 border-l border-t border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -right-px -top-px h-3.5 w-3.5 border-r border-t border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -left-px h-3.5 w-3.5 border-b border-l border-[#34d399]/80" />
        <span aria-hidden="true" className="pointer-events-none absolute -bottom-px -right-px h-3.5 w-3.5 border-b border-r border-[#34d399]/80" />

        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-gradient-to-b from-[#16181d] to-[#131519] px-4 py-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-xs font-semibold tracking-[0.26em] text-[#34d399] whitespace-nowrap shrink-0">
              PRO LUA
            </span>
            <span className="text-white/25" aria-hidden="true">
              /
            </span>
            <span className="font-sans truncate text-xs font-medium text-[#f4f4f5]">
              {outputMode === 'roblox'
                ? isEs
                  ? 'Vista Roblox Luau'
                  : 'Roblox Luau Preview'
                : outputMode === 'canvas'
                  ? isEs
                    ? 'Vista gráfica LÖVE2D'
                    : 'LÖVE2D Canvas View'
                  : isEs
                    ? 'Editor sin límite'
                    : 'Unlimited Editor'}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {running ? (
              <button
                type="button"
                onClick={handleStop}
                className="prolua-chamfer-sm flex items-center gap-1.5 border border-red-400/80 bg-red-950/65 px-3 py-1.5 text-[11px] font-semibold text-red-100 transition-all duration-200 hover:bg-red-900/75 active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3" />
                <span>{isEs ? 'Detener' : 'Stop'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => executeCode(code)}
                className="prolua-btn prolua-btn-primary prolua-chamfer-sm flex items-center gap-1.5 px-3.5 py-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="h-3 w-3" />
                <span>{isEs ? 'Ejecutar' : 'Run'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleClearOutput}
              title={isEs ? 'Limpiar salida' : 'Clear output'}
              className="prolua-btn-ghost prolua-chamfer-sm flex items-center p-1.5 text-[#a1a1aa] cursor-pointer shrink-0"
              aria-label={isEs ? 'Limpiar salida' : 'Clear output'}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleReset}
              title={isEs ? 'Restaurar ejemplo' : 'Reset example'}
              className="prolua-btn-ghost prolua-chamfer-sm flex items-center p-1.5 text-[#a1a1aa] cursor-pointer shrink-0"
              aria-label={isEs ? 'Restaurar ejemplo' : 'Reset example'}
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={isEs ? 'Cerrar editor' : 'Close editor'}
              className="prolua-btn-ghost prolua-chamfer-sm p-1.5 text-[#a1a1aa] cursor-pointer shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* TOP PANEL: Live Console OR Interactive LÖVE2D Canvas */}
        <div className="flex min-h-0 flex-1 flex-col bg-[#0a0b0d]">
          <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-1.5 text-[10px] tracking-wider text-[#a1a1aa]">
            <span>
              {outputMode === 'roblox'
                ? isEs
                  ? 'VISTA ROBLOX LUAU'
                  : 'ROBLOX LUAU PREVIEW'
                : outputMode === 'canvas'
                  ? isEs
                    ? 'SALIDA GRÁFICA (LÖVE2D)'
                    : 'GRAPHICS OUTPUT (LÖVE2D)'
                  : isEs
                    ? 'SALIDA EN VIVO'
                    : 'LIVE OUTPUT'}
            </span>
            <span className="tabular-nums">
              {outputMode === 'roblox' && rbSnapshot
                ? isEs
                  ? `${rbSnapshot.effects.effectCount} efectos · ${rbSnapshot.gui.length} UI · ${result.durationMs} ms`
                  : `${rbSnapshot.effects.effectCount} effects · ${rbSnapshot.gui.length} UI · ${result.durationMs} ms`
                : outputMode === 'canvas'
                  ? running
                    ? isEs
                      ? 'En ejecución · interactivo'
                      : 'Running · interactive'
                    : result.error
                      ? 'Error'
                      : isEs
                        ? 'Listo'
                        : 'Ready'
                  : running
                    ? isEs
                      ? 'Ejecutando...'
                      : 'Running...'
                    : result.error
                      ? 'Error'
                      : cleared
                        ? isEs
                          ? 'Limpia'
                          : 'Cleared'
                        : isEs
                          ? `${result.lines.length} líneas · ${result.durationMs} ms`
                          : `${result.lines.length} lines · ${result.durationMs} ms`}
            </span>
          </div>

          <div ref={outputWrapRef} className="relative min-h-0 flex-1 overflow-hidden">
            {/* Live Roblox Luau Shader / Lighting / ScreenGui Preview */}
            {outputMode === 'roblox' && rbSnapshot && !result.error && (
              <RobloxPreviewCanvas
                snapshot={rbSnapshot}
                lines={result.lines}
                lang={lang}
                onGuiClick={handleRobloxClick}
              />
            )}

            {/* Interactive Canvas rendered whenever code uses love.* */}
            <canvas
              ref={canvasRef}
              tabIndex={0}
              onPointerMove={handleCanvasMove}
              onPointerDown={handleCanvasDown}
              onPointerUp={handleCanvasUp}
              onKeyDown={handleCanvasKey('keydown')}
              onKeyUp={handleCanvasKey('keyup')}
              className={`block h-full w-full outline-none ${
                outputMode === 'canvas' && !result.error ? 'cursor-pointer' : 'hidden'
              }`}
            />

            {/* Standard Console Output */}
            <div
              className={`nexo-scroll h-full w-full overflow-auto px-5 py-4 text-[13px] leading-relaxed ${
                (outputMode === 'canvas' || outputMode === 'roblox') && !result.error ? 'hidden' : 'block'
              }`}
            >
              {result.lines.map((line, i) => (
                <div key={i} className="flex gap-3 whitespace-pre-wrap break-words">
                  <span className="select-none text-[#34d399]/70">&gt;</span>
                  <span className="text-[#f4f4f5]">{line}</span>
                </div>
              ))}

              {result.error && (
                <div className="mt-2 border border-red-400/50 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-100 whitespace-pre-wrap">
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <span className="font-display text-[10px] font-semibold tracking-widest text-red-300">
                      {isEs ? 'ERROR DE EJECUCIÓN' : 'RUNTIME ERROR'}
                    </span>
                    {onExplainError &&
                      result.error !== 'Execution stopped manually.' &&
                      result.error !== 'Ejecución detenida manualmente.' && (
                        <button
                          type="button"
                          onClick={() =>
                            onExplainError(buildExplainErrorPrompt(code, result.error ?? '', lang))
                          }
                          className="flex items-center gap-1 font-mono text-[10px] text-[#34d399] transition-colors hover:text-[#6ee7b7] cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <HelpCircle className="h-3 w-3" aria-hidden="true" />
                          <span>{isEs ? 'Explicar error' : 'Explain error'}</span>
                        </button>
                      )}
                  </div>
                  {result.error}
                </div>
              )}

              {!running && !result.error && result.lines.length === 0 && (
                <p className="font-sans text-xs text-[#71717a]">
                  {isEs
                    ? 'Soporta Lua estándar, gráficos LÖVE2D (love.graphics) y scripts Roblox Luau (Lighting, shaders y ScreenGui).'
                    : 'Supports standard Lua, LÖVE2D graphics (love.graphics), and Roblox Luau scripts (Lighting, shaders, and ScreenGui).'}
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Crisp horizontal luminous blade divider */}
        <div className="h-[1px] w-full bg-gradient-to-r from-[#10b981] via-[#34d399]/40 to-transparent shadow-[0_0_12px_rgba(16,185,129,0.35)]" />

        {/* BOTTOM PANEL: Unlimited Live Lua Code Editor */}
        <div className="flex min-h-0 flex-1 flex-col bg-[#111216]">
          <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#14161a] px-4 py-1.5 text-[10px] tracking-wider text-[#a1a1aa]">
            <span>{isEs ? 'CÓDIGO LUA' : 'LUA CODE'}</span>
            <div className="flex items-center gap-3">
              <span className="tabular-nums">
                {codeLines.length} {isEs ? 'líneas' : 'lines'}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="flex items-center gap-1 font-mono text-[10px] text-[#a1a1aa] transition-colors hover:text-[#34d399] cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="h-3 w-3 text-[#34d399]" aria-hidden="true" />
                    <span className="text-[#34d399]">{isEs ? 'Copiado' : 'Copied'}</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" aria-hidden="true" />
                    <span>{isEs ? 'Copiar' : 'Copy'}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="relative flex min-h-0 flex-1 overflow-hidden">
            <div
              ref={gutterRef}
              aria-hidden="true"
              className="w-14 shrink-0 select-none overflow-hidden border-r border-white/[0.08] bg-[#0b0c0f] py-3 pr-2.5 text-right text-[12px] leading-[1.65] tabular-nums text-[#52525b]"
            >
              {codeLines.map((_, i) => (
                <div key={i}>{i + 1}</div>
              ))}
            </div>

            <div className="relative min-w-0 flex-1">
              <pre
                ref={highlightRef}
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden px-4 py-3 font-mono text-[13px] leading-[1.65] whitespace-pre"
              >
                <code>
                  {codeLines.map((line, i) => (
                    <div key={i}>{line.length > 0 ? renderLuaLine(line, i) : ' '}</div>
                  ))}
                </code>
              </pre>

              <textarea
                ref={textareaRef}
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onScroll={syncScroll}
                onKeyDown={handleKeyDown}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                autoCorrect="off"
                aria-label={isEs ? 'Escribir código Lua' : 'Write Lua code'}
                className="nexo-scroll relative z-10 h-full w-full resize-none bg-transparent px-4 py-3 font-mono text-[13px] leading-[1.65] text-transparent caret-[#34d399] outline-none whitespace-pre overflow-auto selection:bg-[#34d399]/25"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
