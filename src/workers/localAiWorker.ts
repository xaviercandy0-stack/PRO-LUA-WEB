/// <reference lib="webworker" />
import {
  env,
  pipeline,
  TextStreamer,
  type TextGenerationPipeline,
} from '@huggingface/transformers';

// Ensure browser loads weights cleanly from Hugging Face CDN and caches in browser Cache API
env.allowLocalModels = false;
env.useBrowserCache = true;

const MODEL_ID = 'onnx-community/Qwen2.5-Coder-0.5B-Instruct';

type Lang = 'es' | 'en';

interface WorkerMessageIn {
  type: 'load' | 'generate' | 'stop';
  lang?: Lang;
  messages?: { role: 'user' | 'assistant'; text: string }[];
}

interface ProgressInfo {
  status?: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

const SYSTEM_PROMPT_ES = `Eres un amigo programador explicando Lua de forma natural y directa a alguien que recién empieza.
Habla normal, sin sonar como robot. No digas "¡Excelente pregunta!", "¡Genial!", "¡Claro que sí!" ni "En resumen".
En cada respuesta explica siempre:
- Qué hace y para qué sirve (en palabras simples).
- Cuándo se usa en la vida real o en juegos (1 o 2 casos concretos).
- Un ejemplo corto entre \`\`\`lua y \`\`\`.
- Qué sale al correrlo y un reto corto para que pruebe.`;

const SYSTEM_PROMPT_EN = `You are a programmer friend teaching Lua in plain, natural words to a total beginner.
Sound human and direct, not robotic. Never say "Great question!", "Certainly!", "Sure!", or "In summary".
Always cover:
- What it does and why it exists (plain words).
- When you actually use it in real projects or games (1-2 concrete cases).
- One tiny code snippet wrapped in \`\`\`lua and \`\`\`.
- What it outputs and one quick thing to try.`;

let generator: TextGenerationPipeline | null = null;
let activeDevice: 'webgpu' | 'wasm' = 'wasm';
let isLoading = false;
let shouldStop = false;

async function hasWebGpu(): Promise<boolean> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter: () => Promise<unknown | null> };
    };
    if (!nav.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return adapter !== null;
  } catch {
    return false;
  }
}

function sendProgress(info: ProgressInfo) {
  if (info.status === 'progress' && typeof info.progress === 'number') {
    self.postMessage({
      type: 'progress',
      progress: Math.round(info.progress),
      file: info.file ?? '',
    });
  } else if (info.status === 'initiate' && info.file) {
    self.postMessage({
      type: 'status',
      message: `Cargando ${info.file}`,
    });
  }
}

async function ensureModelLoaded(): Promise<void> {
  if (generator) {
    self.postMessage({ type: 'ready', device: activeDevice });
    return;
  }
  if (isLoading) return;
  isLoading = true;

  try {
    const canUseGpu = await hasWebGpu();
    if (canUseGpu) {
      try {
        self.postMessage({ type: 'status', message: 'Iniciando motor WebGPU...' });
        const loaded = await pipeline('text-generation', MODEL_ID, {
          device: 'webgpu',
          dtype: 'q4f16',
          progress_callback: sendProgress,
        });
        generator = loaded as unknown as TextGenerationPipeline;
        activeDevice = 'webgpu';
        self.postMessage({ type: 'ready', device: activeDevice });
        return;
      } catch {
        self.postMessage({
          type: 'status',
          message: 'WebGPU no compatible, cambiando a WASM (CPU)...',
        });
      }
    } else {
      self.postMessage({ type: 'status', message: 'Iniciando motor local WASM (CPU)...' });
    }

    const fallback = await pipeline('text-generation', MODEL_ID, {
      device: 'wasm',
      dtype: 'q4',
      progress_callback: sendProgress,
    });
    generator = fallback as unknown as TextGenerationPipeline;
    activeDevice = 'wasm';
    self.postMessage({ type: 'ready', device: activeDevice });
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : 'No se pudo cargar el modelo local en este navegador.';
    self.postMessage({ type: 'error', error: message });
  } finally {
    isLoading = false;
  }
}

async function runGeneration(
  messages: { role: 'user' | 'assistant'; text: string }[],
  lang: Lang,
) {
  await ensureModelLoaded();
  if (!generator) return;

  shouldStop = false;
  const systemPrompt = lang === 'es' ? SYSTEM_PROMPT_ES : SYSTEM_PROMPT_EN;

  // Keep only last 6 turns so the compact 0.5B local model stays fast and focused
  const recentTurns = messages.slice(-6).map((m) => ({
    role: m.role,
    content: m.text.slice(0, 1200),
  }));

  const chatMessages = [{ role: 'system', content: systemPrompt }, ...recentTurns];

  try {
    let accumulated = '';
    const streamer = new TextStreamer(generator.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (token: string) => {
        if (shouldStop) return;
        accumulated += token;
        self.postMessage({ type: 'delta', text: token });
      },
    });

    await generator(chatMessages, {
      max_new_tokens: 260,
      do_sample: false,
      repetition_penalty: 1.06,
      streamer,
    });

    // Guard in case streamer skipped empty flush
    if (!accumulated && !shouldStop) {
      self.postMessage({ type: 'done' });
      return;
    }

    self.postMessage({ type: 'done' });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Error generando respuesta local.';
    self.postMessage({ type: 'error', error: message });
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerMessageIn>) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'load') {
    void ensureModelLoaded();
  } else if (data.type === 'generate' && data.messages) {
    void runGeneration(data.messages, data.lang === 'en' ? 'en' : 'es');
  } else if (data.type === 'stop') {
    shouldStop = true;
  }
});
