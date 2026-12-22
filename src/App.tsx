/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Code2 } from 'lucide-react';
import { LuaEditorModal } from './components/LuaEditorModal';
import { LuaTrainerModal } from './components/LuaTrainerModal';
import { renderLuaLine } from './utils/luaHighlight';

export type AppLang = 'en' | 'es';

const COPY: Record<
  AppLang,
  {
    headlineTop: string;
    headlineAccent: string;
    intro: string;
    ready: string;
    writing: string;
    starting: string;
    outputLabel: string;
    navAria: string;
    langAria: string;
    trackLabel: string;
    pillars: { id: string; title: string; desc: string }[];
    modules: string[];
  }
> = {
  en: {
    headlineTop: 'Learn Lua,',
    headlineAccent: 'run it live.',
    intro:
      'Lua programming learning center. You will train until you become a professional Lua programmer. We recommend 1 hour per day.',
    ready: 'Ready',
    writing: 'Writing code',
    starting: 'Starting',
    outputLabel: 'OUTPUT',
    navAria: 'Main navigation',
    langAria: 'Select language',
    trackLabel: 'CURRICULUM',
    pillars: [
      { id: '01', title: 'Lua 5.3', desc: 'Core syntax, tables, loops & functions' },
      { id: '02', title: 'LÖVE2D', desc: 'Interactive 2D canvas right in the browser' },
      { id: '03', title: 'Roblox Luau', desc: 'Lighting, shaders & ScreenGui preview' },
    ],
    modules: ['First Words', 'Variables', 'Decisions', 'Loops', 'Functions', 'Tables'],
  },
  es: {
    headlineTop: 'Aprende Lua,',
    headlineAccent: 'ejecútalo en vivo.',
    intro:
      'Centro de aprendizaje de Lua. Entrenarás hasta convertirte en un programador profesional de Lua. Recomendamos 1 hora al día.',
    ready: 'Listo',
    writing: 'Escribiendo código',
    starting: 'Iniciando',
    outputLabel: 'SALIDA',
    navAria: 'Navegación principal',
    langAria: 'Seleccionar idioma',
    trackLabel: 'RUTA',
    pillars: [
      { id: '01', title: 'Lua 5.3', desc: 'Sintaxis base, tablas, bucles y funciones' },
      { id: '02', title: 'LÖVE2D', desc: 'Canvas 2D interactivo en el navegador' },
      { id: '03', title: 'Roblox Luau', desc: 'Lighting, shaders y vista ScreenGui' },
    ],
    modules: ['Primer paso', 'Variables', 'Decisiones', 'Bucles', 'Funciones', 'Tablas'],
  },
};

const LUA_CODE = `local Trainer = {}

function Trainer.practice(name, hours)
  local level = 1 + math.floor(hours / 10)
  return string.format("%s | Level %d | %dh", name, level, hours)
end

for day = 1, 30 do
  if day % 10 == 0 then
    print(Trainer.practice("Developer", day))
  end
end`;

const LUA_OUTPUT = [
  'Developer | Level 2 | 10h',
  'Developer | Level 3 | 20h',
  'Developer | Level 4 | 30h',
];

const TOTAL_CODE_LINES = LUA_CODE.split('\n').length;

function CornerTick({ pos }: { pos: 'tl' | 'tr' | 'bl' | 'br' }) {
  const cls =
    pos === 'tl'
      ? 'left-[-1px] top-[-1px] border-l border-t'
      : pos === 'tr'
        ? 'right-[-1px] top-[-1px] border-r border-t'
        : pos === 'bl'
          ? 'bottom-[-1px] left-[-1px] border-b border-l'
          : 'bottom-[-1px] right-[-1px] border-b border-r';
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute h-3.5 w-3.5 border-[#34d399]/80 ${cls}`}
    />
  );
}

function BrandMark() {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="text-[#34d399]"
      >
        <path d="M12 2L22 12L12 22L2 12L12 2Z" stroke="currentColor" strokeWidth="1.6" />
        <path d="M12 7L17 12L12 17L7 12L12 7Z" fill="currentColor" fillOpacity="0.9" />
      </svg>
      <span className="font-display text-xs font-semibold tracking-[0.3em] text-[#f4f4f5]">
        PRO <span className="text-[#34d399]">LUA</span>
      </span>
    </div>
  );
}

function BackdropGeometry() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      {/* Subtle architectural concentric diamonds anchored behind center */}
      <svg
        viewBox="0 0 800 800"
        fill="none"
        className="prolua-watermark absolute left-1/2 top-1/2 h-[780px] w-[780px] sm:h-[920px] sm:w-[920px]"
      >
        <path
          d="M400 40 L760 400 L400 760 L40 400 Z"
          stroke="rgba(52,211,153,0.11)"
          strokeWidth="1"
        />
        <path
          d="M400 135 L665 400 L400 665 L135 400 Z"
          stroke="rgba(255,255,255,0.055)"
          strokeWidth="1"
          strokeDasharray="4 10"
        />
        <path
          d="M400 245 L555 400 L400 555 L245 400 Z"
          stroke="rgba(52,211,153,0.09)"
          strokeWidth="1"
        />
        <line x1="0" y1="400" x2="800" y2="400" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
        <line x1="400" y1="0" x2="400" y2="800" stroke="rgba(255,255,255,0.035)" strokeWidth="1" />
      </svg>

      {/* Quiet horizontal guide lines framing top and bottom of the stage */}
      <div className="absolute inset-x-10 top-1/2 hidden h-px -translate-y-[260px] bg-gradient-to-r from-transparent via-white/[0.045] to-transparent lg:block" />
      <div className="absolute inset-x-10 top-1/2 hidden h-px translate-y-[260px] bg-gradient-to-r from-transparent via-white/[0.045] to-transparent lg:block" />
    </div>
  );
}

export default function App() {
  const [lang, setLang] = useState<AppLang>('en');
  const [langChosen, setLangChosen] = useState(false);
  const [introCount, setIntroCount] = useState(0);
  const [codeCount, setCodeCount] = useState(0);
  const [phase, setPhase] = useState<'start' | 'intro' | 'pause' | 'code' | 'done'>('start');
  const [trainerOpen, setTrainerOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorInject, setEditorInject] = useState<{ code: string; nonce: number } | null>(null);
  const [trainerInject, setTrainerInject] = useState<{ prompt: string; nonce: number } | null>(null);

  const t = COPY[lang];

  // Sync <html lang> attribute with selected language
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // Wait until user picks a language before starting the typing animation
  useEffect(() => {
    if (!langChosen) return;
    let timer: number | undefined;

    if (phase === 'start') {
      timer = window.setTimeout(() => setPhase('intro'), 360);
    } else if (phase === 'intro') {
      if (introCount < t.intro.length) {
        const ch = t.intro[introCount];
        const delay = ch === '.' ? 220 : ch === ',' ? 120 : 26;
        timer = window.setTimeout(() => setIntroCount((c) => c + 1), delay);
      } else {
        setPhase('pause');
      }
    } else if (phase === 'pause') {
      timer = window.setTimeout(() => setPhase('code'), 460);
    } else if (phase === 'code') {
      if (codeCount < LUA_CODE.length) {
        const ch = LUA_CODE[codeCount];
        const delay = ch === '\n' ? 95 : 19;
        timer = window.setTimeout(() => setCodeCount((c) => c + 1), delay);
      } else {
        setPhase('done');
      }
    }

    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [langChosen, phase, introCount, codeCount, t.intro]);

  const handleChooseLanguage = (chosen: AppLang) => {
    setLang(chosen);
    setIntroCount(0);
    setCodeCount(0);
    setPhase('start');
    setLangChosen(true);
  };

  const handleSwitchLanguage = (next: AppLang) => {
    if (next === lang) return;
    setLang(next);
    if (phase === 'done') {
      setIntroCount(COPY[next].intro.length);
    } else if (phase === 'intro' || phase === 'pause') {
      setIntroCount(Math.min(introCount, COPY[next].intro.length));
    }
  };

  const handleRunInEditor = (snippet: string) => {
    setEditorInject({ code: snippet, nonce: Date.now() });
    setTrainerOpen(false);
    setEditorOpen(true);
  };

  const handleExplainError = (prompt: string) => {
    setTrainerInject({ prompt, nonce: Date.now() });
    setEditorOpen(false);
    setTrainerOpen(true);
  };

  const visibleIntro = t.intro.slice(0, introCount);
  const visibleCodeLines = useMemo(
    () => (codeCount > 0 ? LUA_CODE.slice(0, codeCount).split('\n') : []),
    [codeCount],
  );

  const showCursorOnIntro = phase === 'start' || phase === 'intro' || phase === 'pause';
  const showCodeBlock = phase === 'code' || phase === 'done';
  const animationFinished = phase === 'done';
  const progressRatio = (introCount + codeCount) / (t.intro.length + LUA_CODE.length);

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden overflow-y-auto bg-[#09090b] text-[#f4f4f5] lg:h-screen lg:overflow-hidden">
      {/* Atmospheric matte-obsidian layers */}
      <div aria-hidden="true" className="prolua-aura pointer-events-none fixed inset-0" />
      <div aria-hidden="true" className="prolua-grid pointer-events-none fixed inset-0 opacity-75" />
      <BackdropGeometry />
      <div
        aria-hidden="true"
        className="prolua-scanline pointer-events-none fixed inset-x-0 top-0 h-28"
      />

      {/* Four stretched fading studio-emerald corner borders */}
      <div className="pointer-events-none fixed left-4 top-4 drop-shadow-[0_0_8px_rgba(16,185,129,0.45)] sm:left-5 sm:top-5">
        <div className="prolua-draw-x absolute left-0 top-0 h-[1.5px] w-28 origin-left bg-gradient-to-r from-[#34d399] via-[#10b981]/50 to-transparent sm:w-36" />
        <div className="prolua-draw-y absolute left-0 top-0 h-48 w-[1.5px] origin-top bg-gradient-to-b from-[#34d399] via-[#10b981]/45 to-transparent sm:h-64" />
      </div>

      <div className="pointer-events-none fixed right-4 top-4 drop-shadow-[0_0_8px_rgba(16,185,129,0.45)] sm:right-5 sm:top-5">
        <div className="prolua-draw-x absolute right-0 top-0 h-[1.5px] w-28 origin-right bg-gradient-to-l from-[#34d399] via-[#10b981]/50 to-transparent sm:w-36" />
        <div className="prolua-draw-y absolute right-0 top-0 h-48 w-[1.5px] origin-top bg-gradient-to-b from-[#34d399] via-[#10b981]/45 to-transparent sm:h-64" />
      </div>

      <div className="pointer-events-none fixed bottom-4 left-4 drop-shadow-[0_0_8px_rgba(16,185,129,0.45)] sm:bottom-5 sm:left-5">
        <div className="prolua-draw-y absolute bottom-0 left-0 h-48 w-[1.5px] origin-bottom bg-gradient-to-t from-[#34d399] via-[#10b981]/45 to-transparent sm:h-64" />
        <div className="prolua-draw-x absolute bottom-0 left-0 h-[1.5px] w-28 origin-left bg-gradient-to-r from-[#34d399] via-[#10b981]/50 to-transparent sm:w-36" />
      </div>

      <div className="pointer-events-none fixed bottom-4 right-4 drop-shadow-[0_0_8px_rgba(16,185,129,0.45)] sm:bottom-5 sm:right-5">
        <div className="prolua-draw-y absolute bottom-0 right-0 h-48 w-[1.5px] origin-bottom bg-gradient-to-t from-[#34d399] via-[#10b981]/45 to-transparent sm:h-64" />
        <div className="prolua-draw-x absolute bottom-0 right-0 h-[1.5px] w-28 origin-right bg-gradient-to-l from-[#34d399] via-[#10b981]/50 to-transparent sm:w-36" />
      </div>

      {/* Initial language selection screen shown BEFORE loading the main view */}
      {!langChosen ? (
        <main
          aria-label={t.langAria}
          className="relative z-20 flex min-h-screen w-full items-center justify-center px-6"
        >
          <section className="prolua-modal relative w-full max-w-md border border-white/12 bg-gradient-to-b from-[#121318]/96 to-[#0c0d10]/98 p-8 text-center shadow-[0_32px_90px_rgba(0,0,0,0.82),0_0_48px_rgba(16,185,129,0.06)]">
            <CornerTick pos="tl" />
            <CornerTick pos="tr" />
            <CornerTick pos="bl" />
            <CornerTick pos="br" />

            <div className="mb-7 flex justify-center">
              <BrandMark />
            </div>

            <h1 className="font-display text-lg font-semibold tracking-[0.06em] text-[#f4f4f5] sm:text-xl [text-wrap:balance]">
              Select your language
            </h1>
            <p className="mt-2 font-sans text-xs text-[#a1a1aa]">
              Choose your preferred language · Elige tu idioma
            </p>

            <div className="mt-7 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleChooseLanguage('en')}
                className="prolua-btn prolua-btn-primary prolua-chamfer font-display py-2.5 text-xs font-semibold tracking-[0.18em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34d399] cursor-pointer"
              >
                ENGLISH
              </button>

              <button
                type="button"
                onClick={() => handleChooseLanguage('es')}
                className="prolua-btn prolua-btn-ghost prolua-chamfer font-display py-2.5 text-xs font-semibold tracking-[0.18em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34d399] cursor-pointer"
              >
                ESPAÑOL
              </button>
            </div>
          </section>
        </main>
      ) : (
        <>
          {/* Top-left PRO LUA brand mark + revealed action bar */}
          <div className="fixed left-8 top-7 z-20 flex flex-col items-start gap-3 sm:left-10 sm:top-8">
            <BrandMark />

            <nav
              aria-label={t.navAria}
              className={`flex items-center gap-2.5 transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                animationFinished
                  ? 'translate-y-0 opacity-100 pointer-events-auto'
                  : '-translate-y-2 opacity-0 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => setTrainerOpen(true)}
                style={{ transitionDelay: animationFinished ? '40ms' : '0ms' }}
                className="prolua-btn prolua-btn-ghost prolua-chamfer font-display flex items-center gap-2 px-4 py-2 text-[11px] font-semibold tracking-[0.22em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34d399] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5 text-[#34d399]" aria-hidden="true" />
                <span>TRAINER</span>
              </button>

              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                style={{ transitionDelay: animationFinished ? '110ms' : '0ms' }}
                className="prolua-btn prolua-btn-primary prolua-chamfer font-display flex items-center gap-2 px-4 py-2 text-[11px] font-semibold tracking-[0.22em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#34d399] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>EDITOR</span>
              </button>
            </nav>
          </div>

          {/* Quiet top-right typographic language switch */}
          <div className="fixed right-8 top-7 z-20 flex items-center gap-2 font-mono text-[11px] sm:right-10 sm:top-8">
            <button
              type="button"
              onClick={() => handleSwitchLanguage('en')}
              className={`transition-colors cursor-pointer ${
                lang === 'en' ? 'text-[#34d399]' : 'text-[#71717a] hover:text-[#f4f4f5]'
              }`}
            >
              EN
            </button>
            <span className="text-white/20" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={() => handleSwitchLanguage('es')}
              className={`transition-colors cursor-pointer ${
                lang === 'es' ? 'text-[#34d399]' : 'text-[#71717a] hover:text-[#f4f4f5]'
              }`}
            >
              ES
            </button>
          </div>

          {/* Balanced two-column architectural studio composition */}
          <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-6xl flex-col justify-center px-7 pb-16 pt-32 sm:px-12 lg:h-full lg:pt-24 lg:pb-20">
            <div className="grid items-center gap-10 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14">
              {/* Left editorial column: headline, typed intro, and 3-runtime capability ledger */}
              <div className="prolua-stage-enter min-w-0">
                <h1 className="font-display text-3xl font-semibold leading-[1.06] tracking-[-0.015em] text-[#f4f4f5] sm:text-5xl lg:text-[54px] [text-wrap:balance]">
                  {t.headlineTop}
                  <br />
                  <span className="bg-gradient-to-r from-[#34d399] via-[#6ee7b7] to-[#10b981] bg-clip-text text-transparent">
                    {t.headlineAccent}
                  </span>
                </h1>

                <p className="mt-5 min-h-[4.25rem] max-w-lg text-[15px] leading-[1.68] text-[#d4d4d8] sm:text-[15.5px]">
                  {visibleIntro}
                  {showCursorOnIntro && (
                    <span className="nexo-cursor ml-1 inline-block h-[1.05em] w-[0.52em] translate-y-[0.16em] bg-[#34d399] align-baseline" />
                  )}
                </p>

                {/* Hairline-divided capability ledger */}
                <div className="mt-8 max-w-lg border-t border-white/[0.08]">
                  {t.pillars.map((pillar, idx) => (
                    <div
                      key={pillar.id}
                      className="flex items-baseline gap-4 border-b border-white/[0.07] py-3 transition-opacity duration-500"
                      style={{ transitionDelay: `${idx * 70}ms` }}
                    >
                      <span className="font-mono text-[11px] tabular-nums text-[#34d399]/85">
                        {pillar.id}
                      </span>
                      <span className="font-display w-28 shrink-0 text-xs font-semibold tracking-[0.06em] text-[#f4f4f5]">
                        {pillar.title}
                      </span>
                      <span className="font-sans text-xs text-[#a1a1aa]">{pillar.desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right architectural carbon console frame with live typed code + simulated output */}
              <div
                className={`prolua-stage-enter relative w-full border bg-gradient-to-b from-[#111216]/95 to-[#0c0d10]/96 transition-shadow duration-700 ${
                  animationFinished
                    ? 'border-white/15 shadow-[0_32px_90px_rgba(0,0,0,0.78),0_0_48px_rgba(16,185,129,0.08)]'
                    : 'border-white/10 shadow-[0_28px_80px_rgba(0,0,0,0.72)]'
                }`}
              >
                {/* Razor-thin progress hairline tracing the intro sequence */}
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[1.5px] overflow-hidden bg-white/[0.06]"
                >
                  <div
                    className="h-full w-full origin-left bg-gradient-to-r from-[#10b981] via-[#34d399] to-[#10b981] transition-transform duration-150 ease-out"
                    style={{ transform: `scaleX(${Math.max(0.02, progressRatio)})` }}
                  />
                </div>
                <CornerTick pos="tl" />
                <CornerTick pos="tr" />
                <CornerTick pos="bl" />
                <CornerTick pos="br" />

                {/* Clean top chrome header */}
                <div className="flex items-center justify-between border-b border-white/[0.08] bg-[#14161a]/90 px-5 py-2.5 text-[11px] text-[#a1a1aa]">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="text-[#f4f4f5]">trainer.lua</span>
                    <span className="text-white/25" aria-hidden="true">
                      ·
                    </span>
                    <span>Lua 5.3 &amp; Luau</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#71717a]">
                    {animationFinished ? t.ready : showCodeBlock ? t.writing : t.starting}
                  </span>
                </div>

                {/* Real Lua code block with aligned line-number gutter */}
                <div className="px-5 py-5 sm:px-6 sm:py-6">
                  <div className="flex min-h-[14.25rem] font-mono text-[11px] leading-[1.7] sm:text-[12.5px]">
                    <div
                      aria-hidden="true"
                      className={`mr-4 select-none border-r border-white/[0.08] pr-3 text-right tabular-nums text-[#52525b] transition-opacity duration-500 ${
                        showCodeBlock ? 'opacity-100' : 'opacity-0'
                      }`}
                    >
                      {Array.from({ length: TOTAL_CODE_LINES }, (_, idx) => (
                        <div
                          key={idx}
                          className={
                            idx < visibleCodeLines.length
                              ? 'opacity-100 transition-opacity duration-200'
                              : 'opacity-25'
                          }
                        >
                          {idx + 1}
                        </div>
                      ))}
                    </div>

                    <pre className="min-w-0 flex-1 overflow-hidden">
                      <code>
                        {visibleCodeLines.map((line, i) => {
                          const isLastLine = i === visibleCodeLines.length - 1;
                          return (
                            <div key={i} className="whitespace-pre-wrap break-words sm:whitespace-pre">
                              {line.length > 0 ? renderLuaLine(line, i) : ' '}
                              {showCodeBlock && isLastLine && (
                                <span className="nexo-cursor ml-0.5 inline-block h-[1.05em] w-[0.52em] translate-y-[0.18em] bg-[#34d399] align-baseline" />
                              )}
                            </div>
                          );
                        })}
                      </code>
                    </pre>
                  </div>
                </div>

                {/* Live output tray revealed once the code finishes typing */}
                <div className="border-t border-white/[0.08] bg-[#0a0b0d]/95 px-5 py-3.5 sm:px-6">
                  <div className="mb-2 flex items-center justify-between font-mono text-[10px] tracking-[0.18em] text-[#71717a]">
                    <span>{t.outputLabel}</span>
                    <span className="tabular-nums text-[#34d399]/80">
                      {animationFinished ? (lang === 'es' ? '3 líneas' : '3 lines') : '—'}
                    </span>
                  </div>
                  <div className="min-h-[3.75rem] space-y-1 font-mono text-[11.5px] leading-relaxed">
                    {animationFinished ? (
                      LUA_OUTPUT.map((line, i) => (
                        <div
                          key={line}
                          style={{ animationDelay: `${i * 110}ms` }}
                          className="prolua-out-line flex items-center gap-2.5 text-[#d4d4d8]"
                        >
                          <span className="select-none text-[#34d399]/75">&gt;</span>
                          <span>{line}</span>
                        </div>
                      ))
                    ) : (
                      <div className="font-mono text-[11px] text-[#52525b]">...</div>
                    )}
                  </div>
                </div>

                {/* Subtle bottom edge highlight lighting up once finished */}
                <div
                  aria-hidden="true"
                  className={`h-[1px] w-full bg-gradient-to-r from-transparent via-[#34d399]/70 to-transparent transition-opacity duration-700 ${
                    animationFinished ? 'opacity-80' : 'opacity-20'
                  }`}
                />
              </div>
            </div>
          </main>

          {/* Quiet bottom learning-track strip grounding the viewport */}
          <footer
            aria-label={t.trackLabel}
            className="pointer-events-none fixed inset-x-10 bottom-7 z-10 hidden items-center justify-between border-t border-white/[0.07] pt-3.5 font-mono text-[10.5px] text-[#71717a] lg:flex"
          >
            <span className="tracking-[0.22em] text-[#a1a1aa]">{t.trackLabel}</span>
            <div className="flex items-center gap-6">
              {t.modules.map((mod, idx) => (
                <div key={mod} className="flex items-center gap-2">
                  <span className="tabular-nums text-[#34d399]/70">0{idx + 1}</span>
                  <span>{mod}</span>
                </div>
              ))}
            </div>
          </footer>

          {/* Real AI Lua Trainer */}
          <LuaTrainerModal
            open={trainerOpen}
            lang={lang}
            onLangChange={handleSwitchLanguage}
            onRunInEditor={handleRunInEditor}
            injectedPrompt={trainerInject}
            onClose={() => setTrainerOpen(false)}
          />

          {/* Live Lua Editor & Output */}
          <LuaEditorModal
            open={editorOpen}
            lang={lang}
            injectedCode={editorInject}
            onExplainError={handleExplainError}
            onClose={() => setEditorOpen(false)}
          />
        </>
      )}
    </div>
  );
}
