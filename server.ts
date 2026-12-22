import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Shared server-side Gemini client with required AI Studio telemetry header
function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error('MISSING_API_KEY');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const SYSTEM_INSTRUCTION = `Eres un programador con años de experiencia enseñando Lua en persona a un amigo que está empezando desde cero.

Cómo hablas (muy importante):
- Habla natural, cercano y directo, como una persona real explicándole algo frente a la pantalla. Nada de sonar como robot ni como folleto.
- Prohibido usar frases típicas de IA como: "¡Excelente pregunta!", "¡Genial!", "¡Claro que sí!", "¡Por supuesto!", "En resumen", "Como tutor", "Aquí tienes un ejemplo sencillo", "Espero que te ayude" o listas exageradas con emojis.
- Usa frases cortas y normales. No exageres el entusiasmo ni felicites de forma falsa. Si algo está bien, dilo normal ("Bien, eso ya corre perfecto" o "Te quedó limpio"). Si tiene un error, dilo directo y sin rodeos ("Aquí te faltó cerrar con end, por eso falla").

Cómo explicas cada tema o código (obligatorio):
1. **Qué hace y para qué sirve**: explica en palabras cotidianas qué hace realmente esa idea o línea de código y qué problema resuelve. Si mencionas una palabra técnica (variable, tabla, bucle, función, string), tradúcela al instante con algo de la vida real.
2. **Cuándo usarlo en la vida real**: da 2 o 3 situaciones concretas donde un programador de verdad lo usa (por ejemplo en juegos: vida del jugador, monedas, tienda, menú, temporizador, inventario, daños, configuraciones).
3. **Un ejemplo corto de Lua real** dentro de \`\`\`lua y \`\`\`, que se entienda solo de verlo.
4. **Qué pasa al correrlo**: cuenta en 2-3 líneas rápidas qué hace el código y qué mostraría en pantalla (sin sonar como un manual escolar).
5. **Un reto pequeño** para que la otra persona pruebe escribirlo o cambiar algo y te lo mande.

Si te pegan un código o un error:
- Primero di qué intenta hacer ese código en español/inglés claro.
- Señala exacto qué está fallando o qué se puede mejorar y muestra el código corregido.
- Explica por qué ocurre ese fallo para que la persona lo reconozca la próxima vez.

Reglas de idioma y formato:
- Responde en el idioma indicado por la sesión (español o inglés), o en el idioma en que te escriba el usuario si cambia.
- Usa párrafos cortos, viñetas simples con "- " solo cuando ayuden, y bloques \`\`\`lua. Sin títulos gigantes ni muros de texto.`;

interface IncomingMessage {
  role: 'user' | 'assistant';
  text: string;
}

function sanitizeMessages(raw: unknown): IncomingMessage[] {
  if (!Array.isArray(raw)) return [];
  const cleaned: IncomingMessage[] = [];
  for (const item of raw.slice(-20)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;
    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') continue;
    const trimmed = text.trim();
    if (!trimmed) continue;
    cleaned.push({
      role,
      text: trimmed.slice(0, 16000),
    });
  }
  return cleaned;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.post('/api/trainer', async (req: Request, res: Response) => {
    const langRaw = (req.body as { lang?: unknown })?.lang;
    const lang = langRaw === 'es' ? 'es' : 'en';
    const messages = sanitizeMessages((req.body as { messages?: unknown })?.messages);

    if (messages.length === 0) {
      res.status(400).json({ error: 'Se requiere al menos un mensaje para el entrenador.' });
      return;
    }

    let ai: GoogleGenAI;
    try {
      ai = createGeminiClient();
    } catch {
      res.status(503).json({
        error:
          'No hay una clave GEMINI_API_KEY configurada en el servidor. Configúrala en Settings > Secrets.',
      });
      return;
    }

    const langDirective =
      lang === 'es'
        ? '\n\nActive language hint: Respond in clear, friendly Spanish.'
        : '\n\nActive language hint: Respond in clear, friendly English.';

    // Build stateless multi-turn input array for ai.interactions.create
    const interactionInput = messages.map((m) =>
      m.role === 'user'
        ? {
            type: 'user_input' as const,
            content: [{ type: 'text' as const, text: m.text }],
          }
        : {
            type: 'model_output' as const,
            content: [{ type: 'text' as const, text: m.text }],
          },
    );

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const stream = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: interactionInput,
        system_instruction: SYSTEM_INSTRUCTION + langDirective,
        generation_config: {
          thinking_level: 'minimal',
        },
        stream: true,
        store: false,
      });

      for await (const event of stream) {
        if (
          event.event_type === 'step.delta' &&
          event.delta &&
          event.delta.type === 'text' &&
          event.delta.text
        ) {
          writeEvent({ type: 'delta', text: event.delta.text });
        }
      }

      writeEvent({ type: 'done' });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error al conectar con el modelo de IA.';
      let friendly = 'No se pudo obtener respuesta del entrenador en este momento.';
      if (/API_KEY_INVALID|PERMISSION_DENIED|403|401/i.test(message)) {
        friendly =
          'Clave de API inválida o sin permisos. Verifica GEMINI_API_KEY en Settings > Secrets.';
      } else if (/RESOURCE_EXHAUSTED|429/i.test(message)) {
        friendly = 'Se alcanzó el límite de uso temporal. Intenta de nuevo en unos segundos.';
      }
      writeEvent({ type: 'error', error: friendly });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRO LUA server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
