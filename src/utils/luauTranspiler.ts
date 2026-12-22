/**
 * String- and comment-aware Luau -> Lua 5.3 compatibility preprocessor.
 * Lets real Roblox Luau scripts pasted from the internet run inside fengari-web
 * without failing on common Luau syntax extensions.
 */

interface Segment {
  kind: 'code' | 'string' | 'comment';
  text: string;
}

function tokenizeSegments(src: string): Segment[] {
  const segments: Segment[] = [];
  let i = 0;
  const n = src.length;
  let codeStart = 0;

  const flushCode = (end: number) => {
    if (end > codeStart) {
      segments.push({ kind: 'code', text: src.slice(codeStart, end) });
    }
  };

  while (i < n) {
    const ch = src[i];
    const next = src[i + 1];

    // Comments: --[[ ... ]] or -- ... \n
    if (ch === '-' && next === '-') {
      flushCode(i);
      const longMatch = src.slice(i + 2).match(/^\[(=*)\[/);
      if (longMatch) {
        const close = ']' + longMatch[1] + ']';
        const closeIdx = src.indexOf(close, i + 2 + longMatch[0].length);
        const end = closeIdx === -1 ? n : closeIdx + close.length;
        segments.push({ kind: 'comment', text: src.slice(i, end) });
        i = end;
        codeStart = i;
        continue;
      }
      const nlIdx = src.indexOf('\n', i + 2);
      const end = nlIdx === -1 ? n : nlIdx;
      segments.push({ kind: 'comment', text: src.slice(i, end) });
      i = end;
      codeStart = i;
      continue;
    }

    // Long string literal: [[ ... ]] or [=[ ... ]=]
    if (ch === '[' && (next === '[' || next === '=')) {
      const longMatch = src.slice(i).match(/^\[(=*)\[/);
      if (longMatch) {
        flushCode(i);
        const close = ']' + longMatch[1] + ']';
        const closeIdx = src.indexOf(close, i + longMatch[0].length);
        const end = closeIdx === -1 ? n : closeIdx + close.length;
        segments.push({ kind: 'string', text: src.slice(i, end) });
        i = end;
        codeStart = i;
        continue;
      }
    }

    // Quoted strings: "...", '...', or Luau backtick interpolated string `...`
    if (ch === '"' || ch === "'" || ch === '`') {
      flushCode(i);
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === quote) {
          j += 1;
          break;
        }
        if (src[j] === '\n' && quote !== '`') break;
        j += 1;
      }
      const raw = src.slice(i, j);
      if (quote === '`') {
        segments.push({ kind: 'string', text: convertBacktickString(raw) });
      } else {
        segments.push({ kind: 'string', text: raw });
      }
      i = j;
      codeStart = i;
      continue;
    }

    i += 1;
  }

  flushCode(n);
  return segments;
}

function convertBacktickString(raw: string): string {
  const inner = raw.slice(1, raw.endsWith('`') ? -1 : raw.length);
  const parts: string[] = [];
  let i = 0;
  let buf = '';
  const flush = () => {
    if (buf.length > 0) {
      parts.push(JSON.stringify(buf));
      buf = '';
    }
  };
  while (i < inner.length) {
    if (inner[i] === '\\' && i + 1 < inner.length) {
      buf += inner[i] + inner[i + 1];
      i += 2;
      continue;
    }
    if (inner[i] === '{') {
      const end = inner.indexOf('}', i + 1);
      if (end !== -1) {
        flush();
        const expr = inner.slice(i + 1, end).trim();
        if (expr) {
          parts.push(`tostring(${expr})`);
        }
        i = end + 1;
        continue;
      }
    }
    buf += inner[i];
    i += 1;
  }
  flush();
  return parts.length === 0 ? '""' : `(${parts.join(' .. ')})`;
}

function transformCodeChunk(code: string): string {
  let out = code;

  // 1. Remove standalone Luau type alias lines: `type Foo = ...` / `export type Foo = ...`
  out = out.replace(/^[ \t]*(?:export[ \t]+)?type[ \t]+[A-Za-z_]\w*[ \t]*=[^\n]*/gm, '');

  // 2. Replace Luau compound assignments: `lhs += rhs` -> `lhs = (lhs) + (rhs)`
  out = out.replace(
    /^([ \t]*)([A-Za-z_][\w.]*(?:\[[^\]\n]+\])?)[ \t]*(\+=|-=|\*=|\/=|%=|\^=|\.\.=)[ \t]*([^\n;]+)/gm,
    (_m, indent: string, lhs: string, op: string, rhs: string) => {
      const luaOp = op.slice(0, -1);
      const trimmedRhs = rhs.trim();
      return `${indent}${lhs} = (${lhs}) ${luaOp} (${trimmedRhs})`;
    },
  );

  // 3. Strip simple local variable type annotations: `local x: number = 5` -> `local x = 5`
  out = out.replace(
    /\blocal[ \t]+([A-Za-z_]\w*)[ \t]*:[ \t]*[A-Za-z_][\w.<>?| \t\[\]]*(?=[ \t]*=|[ \t]*\n|$)/g,
    'local $1',
  );

  // 4. Strip `:: Type` assertions (common in Roblox Luau)
  out = out.replace(/::[ \t]*[A-Za-z_][\w.<>?|]*/g, '');

  // 5. Remove simple `continue` statements inside loops if standalone on a line
  out = out.replace(/^([ \t]*)continue\b[ \t]*$/gm, '$1-- continue');

  // 6. Strip numeric underscore separators: `1_000_000` -> `1000000`
  out = out.replace(/\b(\d[\d_]*)(\.[\d_]+)?\b/g, (_m, intPart: string, fracPart?: string) => {
    const cleanInt = intPart.replace(/_/g, '');
    const cleanFrac = fracPart ? fracPart.replace(/_/g, '') : '';
    return cleanInt + cleanFrac;
  });

  return out;
}

export function transpileLuau(source: string): string {
  // First normalize CRLF line endings and strip optional UTF-8 BOM
  const clean = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');

  // Quick check: if it has zero Luau markers, skip heavy rewriting
  if (
    !/(\+=|-=|\*=|\/=|%=|\^=|\.\.=|`|\bexport[ \t]+type\b|\btype[ \t]+[A-Za-z_]|::|\bcontinue\b|\d_\d|\blocal[ \t]+\w+[ \t]*:)/.test(
      clean,
    )
  ) {
    return clean;
  }

  const segments = tokenizeSegments(clean);
  return segments
    .map((seg) => (seg.kind === 'code' ? transformCodeChunk(seg.text) : seg.text))
    .join('');
}
