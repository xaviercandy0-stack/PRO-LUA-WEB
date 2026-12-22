/// <reference lib="webworker" />
import * as fengari from 'fengari-web';
import { transpileLuau } from '../utils/luauTranspiler';
import { ROBLOX_SHIM_LUA } from './robloxShim';

export type DrawCommand =
  | { op: 'clear'; r: number; g: number; b: number; a: number }
  | { op: 'color'; r: number; g: number; b: number; a: number }
  | { op: 'lineWidth'; w: number }
  | { op: 'fontSize'; size: number }
  | { op: 'rect'; mode: string; x: number; y: number; w: number; h: number; rx: number; ry: number }
  | { op: 'circle'; mode: string; x: number; y: number; r: number }
  | { op: 'ellipse'; mode: string; x: number; y: number; rx: number; ry: number }
  | { op: 'line'; pts: number[] }
  | { op: 'polygon'; mode: string; pts: number[] }
  | { op: 'points'; pts: number[] }
  | { op: 'text'; text: string; x: number; y: number; limit?: number; align?: string }
  | { op: 'push' }
  | { op: 'pop' }
  | { op: 'translate'; x: number; y: number }
  | { op: 'rotate'; a: number }
  | { op: 'scale'; sx: number; sy: number };

interface RunRequest {
  type: 'run';
  runId: number;
  code: string;
  width: number;
  height: number;
  lang?: 'en' | 'es';
}

interface InputRequest {
  type: 'input';
  kind: 'mousemove' | 'mousedown' | 'mouseup' | 'keydown' | 'keyup';
  x?: number;
  y?: number;
  dx?: number;
  dy?: number;
  button?: number;
  key?: string;
}

interface ResizeRequest {
  type: 'resize';
  width: number;
  height: number;
}

interface StopRequest {
  type: 'stop';
}

interface RbClickRequest {
  type: 'rbclick';
  id: number;
}

type WorkerMsg = RunRequest | InputRequest | ResizeRequest | StopRequest | RbClickRequest;

const vm = (fengari as unknown as { default?: typeof fengari }).default ?? fengari;
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = vm;

let activeL: unknown = null;
let activeLoopId: number | null = null;
let activeRunId = 0;
let canvasW = 760;
let canvasH = 300;
let windowTitle = 'PRO LUA';
let bgColor = { r: 0, g: 0, b: 0, a: 1 };
let currentColor = { r: 1, g: 1, b: 1, a: 1 };
let currentFontSize = 14;
let currentLineWidth = 1;
let drawCommands: DrawCommand[] = [];
let consoleLines: string[] = [];
let hasGraphicsActivity = false;

// Live input state pushed from the browser canvas
const pressedKeys = new Set<string>();
const pressedButtons = new Set<number>();
let mouseX = 0;
let mouseY = 0;

let currentLang: 'en' | 'es' = 'en';

function formatLuaError(raw: string): string {
  const linePrefix = currentLang === 'es' ? 'Línea ' : 'Line ';
  const cleaned = raw.replace(/^\[string ".*?"\]:/, linePrefix);
  if (/too many local variables/i.test(cleaned)) {
    return currentLang === 'es'
      ? `${cleaned} (Lua permite máx. 200 variables locales por bloque; usa tablas o funciones para organizar más).`
      : `${cleaned} (Lua allows up to 200 local variables per block; use tables or functions to organize more).`;
  }
  return cleaned;
}

function callGlobalBool(L: unknown, fnName: string): boolean {
  const api = lua as unknown as {
    lua_isfunction: (s: unknown, idx: number) => boolean;
    lua_toboolean: (s: unknown, idx: number) => boolean;
  };
  lua.lua_getglobal(L, to_luastring(fnName));
  if (!api.lua_isfunction(L, -1)) {
    lua.lua_pop(L, 1);
    return false;
  }
  if (lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK) {
    lua.lua_pop(L, 1);
    return false;
  }
  const val = api.lua_toboolean(L, -1);
  lua.lua_pop(L, 1);
  return val;
}

function readRobloxSnapshot(L: unknown): unknown | null {
  const api = lua as unknown as {
    lua_isfunction: (s: unknown, idx: number) => boolean;
  };
  lua.lua_getglobal(L, to_luastring('__prolua_rb_snapshot_json'));
  if (!api.lua_isfunction(L, -1)) {
    lua.lua_pop(L, 1);
    return null;
  }
  if (lua.lua_pcall(L, 0, 1, 0) !== lua.LUA_OK) {
    lua.lua_pop(L, 1);
    return null;
  }
  const raw = to_jsstring(lua.lua_tostring(L, -1));
  lua.lua_pop(L, 1);
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function callRobloxClick(L: unknown, id: number): void {
  const api = lua as unknown as {
    lua_isfunction: (s: unknown, idx: number) => boolean;
    lua_pushnumber: (s: unknown, n: number) => void;
  };
  lua.lua_getglobal(L, to_luastring('__prolua_rb_click'));
  if (!api.lua_isfunction(L, -1)) {
    lua.lua_pop(L, 1);
    return;
  }
  api.lua_pushnumber(L, id);
  lua.lua_pcall(L, 1, 1, 0);
  lua.lua_pop(L, 1);
}

function callRobloxStep(L: unknown, dt: number): void {
  const api = lua as unknown as {
    lua_isfunction: (s: unknown, idx: number) => boolean;
    lua_pushnumber: (s: unknown, n: number) => void;
  };
  lua.lua_getglobal(L, to_luastring('__prolua_rb_step'));
  if (!api.lua_isfunction(L, -1)) {
    lua.lua_pop(L, 1);
    return;
  }
  api.lua_pushnumber(L, dt);
  lua.lua_pcall(L, 1, 0, 0);
}

function normColorChannel(v: number, is255: boolean): number {
  const n = Number.isFinite(v) ? v : 1;
  return Math.max(0, Math.min(1, is255 ? n / 255 : n));
}

function parseColorArgs(r: number, g: number, b: number, a?: number) {
  const is255 = r > 1 || g > 1 || b > 1 || (a !== undefined && a > 1);
  return {
    r: normColorChannel(r, is255),
    g: normColorChannel(g, is255),
    b: normColorChannel(b, is255),
    a: a === undefined ? 1 : normColorChannel(a, is255),
  };
}

function cleanupState() {
  if (activeLoopId !== null) {
    self.clearInterval(activeLoopId);
    activeLoopId = null;
  }
  if (activeL) {
    try {
      lua.lua_close(activeL);
    } catch {
      // Ignore already-closed state
    }
    activeL = null;
  }
  drawCommands = [];
  consoleLines = [];
  hasGraphicsActivity = false;
  bgColor = { r: 0, g: 0, b: 0, a: 1 };
  currentColor = { r: 1, g: 1, b: 1, a: 1 };
  currentFontSize = 14;
  currentLineWidth = 1;
}

// Helper for calling optional love.<callback>(...) cleanly
function callLoveCallback(
  L: unknown,
  name: string,
  pushArgs?: () => number,
): string | null {
  lua.lua_getglobal(L, to_luastring('love'));
  if (!lua.lua_istable(L, -1)) {
    lua.lua_pop(L, 1);
    return null;
  }
  const typeFn = (lua as unknown as {
    lua_getfield: (s: unknown, idx: number, k: Uint8Array) => number;
    lua_isfunction: (s: unknown, idx: number) => boolean;
    lua_remove: (s: unknown, idx: number) => void;
    lua_tonumber: (s: unknown, idx: number) => number;
    lua_pushnumber: (s: unknown, n: number) => void;
    lua_pushboolean: (s: unknown, b: boolean) => void;
    lua_pushstring: (s: unknown, s2: Uint8Array) => void;
    lua_newtable: (s: unknown) => void;
  });

  typeFn.lua_getfield(L, -1, to_luastring(name));
  if (!typeFn.lua_isfunction(L, -1)) {
    lua.lua_pop(L, 2);
    return null;
  }
  typeFn.lua_remove(L, -2); // remove 'love' table beneath function
  const nargs = pushArgs ? pushArgs() : 0;
  const status = lua.lua_pcall(L, nargs, 0, 0);
  if (status !== lua.LUA_OK) {
    const errRaw = to_jsstring(lua.lua_tostring(L, -1));
    lua.lua_pop(L, 1);
    return formatLuaError(errRaw);
  }
  return null;
}

function hasLoveCallback(L: unknown, name: string): boolean {
  const api = lua as unknown as {
    lua_getfield: (s: unknown, idx: number, k: Uint8Array) => number;
    lua_isfunction: (s: unknown, idx: number) => boolean;
  };
  lua.lua_getglobal(L, to_luastring('love'));
  if (!lua.lua_istable(L, -1)) {
    lua.lua_pop(L, 1);
    return false;
  }
  api.lua_getfield(L, -1, to_luastring(name));
  const ok = api.lua_isfunction(L, -1);
  lua.lua_pop(L, 2);
  return ok;
}

function registerLoveApi(L: unknown) {
  const api = lua as unknown as {
    lua_newtable: (s: unknown) => void;
    lua_tonumber: (s: unknown, idx: number) => number;
    lua_toboolean: (s: unknown, idx: number) => boolean;
    lua_pushnumber: (s: unknown, n: number) => void;
    lua_pushboolean: (s: unknown, b: boolean) => void;
    lua_pushstring: (s: unknown, str: Uint8Array) => void;
    lua_pushvalue: (s: unknown, idx: number) => void;
    lua_isnumber: (s: unknown, idx: number) => boolean;
    lua_isstring: (s: unknown, idx: number) => boolean;
    lua_rawgeti: (s: unknown, idx: number, n: number) => number;
    lua_rawlen: (s: unknown, idx: number) => number;
  };

  const setFn = (name: string, fn: (state: unknown) => number) => {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setfield(L, -2, to_luastring(name));
  };

  const readNumber = (state: unknown, idx: number, fallback = 0): number => {
    if (lua.lua_gettop(state) < idx) return fallback;
    return api.lua_isnumber(state, idx) ? api.lua_tonumber(state, idx) : fallback;
  };

  const readString = (state: unknown, idx: number, fallback = ''): string => {
    if (lua.lua_gettop(state) < idx) return fallback;
    const res = lauxlib.luaL_tolstring(state, idx);
    const out = res ? to_jsstring(res) : fallback;
    lua.lua_pop(state, 1);
    return out;
  };

  const readPointList = (state: unknown, startIdx: number): number[] => {
    const pts: number[] = [];
    const top = lua.lua_gettop(state);
    if (top >= startIdx && lua.lua_istable(state, startIdx)) {
      const len = api.lua_rawlen(state, startIdx);
      for (let i = 1; i <= len; i++) {
        api.lua_rawgeti(state, startIdx, i);
        pts.push(api.lua_tonumber(state, -1));
        lua.lua_pop(state, 1);
      }
    } else {
      for (let i = startIdx; i <= top; i++) {
        pts.push(readNumber(state, i, 0));
      }
    }
    return pts;
  };

  const pushFontObject = (state: unknown, size: number) => {
    api.lua_newtable(state);
    api.lua_pushnumber(state, size);
    lua.lua_setfield(state, -2, to_luastring('_size'));

    lua.lua_pushjsfunction(state, (s: unknown) => {
      const text = readString(s, 2, '');
      api.lua_pushnumber(s, Math.round(text.length * size * 0.62));
      return 1;
    });
    lua.lua_setfield(state, -2, to_luastring('getWidth'));

    lua.lua_pushjsfunction(state, (s: unknown) => {
      api.lua_pushnumber(s, Math.round(size * 1.25));
      return 1;
    });
    lua.lua_setfield(state, -2, to_luastring('getHeight'));
  };

  // Root love table
  api.lua_newtable(L);

  // love.graphics
  api.lua_newtable(L);

  setFn('setColor', (s) => {
    let r = 1,
      g = 1,
      b = 1,
      a: number | undefined;
    if (lua.lua_istable(s, 1)) {
      api.lua_rawgeti(s, 1, 1);
      r = api.lua_tonumber(s, -1);
      api.lua_rawgeti(s, 1, 2);
      g = api.lua_tonumber(s, -1);
      api.lua_rawgeti(s, 1, 3);
      b = api.lua_tonumber(s, -1);
      if (api.lua_rawlen(s, 1) >= 4) {
        api.lua_rawgeti(s, 1, 4);
        a = api.lua_tonumber(s, -1);
        lua.lua_pop(s, 1);
      }
      lua.lua_pop(s, 3);
    } else {
      r = readNumber(s, 1, 1);
      g = readNumber(s, 2, 1);
      b = readNumber(s, 3, 1);
      a = lua.lua_gettop(s) >= 4 ? readNumber(s, 4, 1) : undefined;
    }
    currentColor = parseColorArgs(r, g, b, a);
    drawCommands.push({ op: 'color', ...currentColor });
    return 0;
  });

  setFn('getColor', (s) => {
    api.lua_pushnumber(s, currentColor.r);
    api.lua_pushnumber(s, currentColor.g);
    api.lua_pushnumber(s, currentColor.b);
    api.lua_pushnumber(s, currentColor.a);
    return 4;
  });

  setFn('setBackgroundColor', (s) => {
    const r = readNumber(s, 1, 0);
    const g = readNumber(s, 2, 0);
    const b = readNumber(s, 3, 0);
    const a = lua.lua_gettop(s) >= 4 ? readNumber(s, 4, 1) : undefined;
    bgColor = parseColorArgs(r, g, b, a);
    hasGraphicsActivity = true;
    return 0;
  });

  setFn('getBackgroundColor', (s) => {
    api.lua_pushnumber(s, bgColor.r);
    api.lua_pushnumber(s, bgColor.g);
    api.lua_pushnumber(s, bgColor.b);
    api.lua_pushnumber(s, bgColor.a);
    return 4;
  });

  setFn('clear', (s) => {
    hasGraphicsActivity = true;
    const c =
      lua.lua_gettop(s) >= 3
        ? parseColorArgs(readNumber(s, 1, 0), readNumber(s, 2, 0), readNumber(s, 3, 0), readNumber(s, 4, 1))
        : bgColor;
    drawCommands.push({ op: 'clear', ...c });
    return 0;
  });

  setFn('rectangle', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'rect',
      mode: readString(s, 1, 'fill'),
      x: readNumber(s, 2, 0),
      y: readNumber(s, 3, 0),
      w: readNumber(s, 4, 40),
      h: readNumber(s, 5, 40),
      rx: readNumber(s, 6, 0),
      ry: readNumber(s, 7, readNumber(s, 6, 0)),
    });
    return 0;
  });

  setFn('circle', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'circle',
      mode: readString(s, 1, 'fill'),
      x: readNumber(s, 2, 0),
      y: readNumber(s, 3, 0),
      r: readNumber(s, 4, 20),
    });
    return 0;
  });

  setFn('ellipse', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'ellipse',
      mode: readString(s, 1, 'fill'),
      x: readNumber(s, 2, 0),
      y: readNumber(s, 3, 0),
      rx: readNumber(s, 4, 20),
      ry: readNumber(s, 5, 12),
    });
    return 0;
  });

  setFn('line', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({ op: 'line', pts: readPointList(s, 1) });
    return 0;
  });

  setFn('polygon', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'polygon',
      mode: readString(s, 1, 'fill'),
      pts: readPointList(s, 2),
    });
    return 0;
  });

  setFn('points', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({ op: 'points', pts: readPointList(s, 1) });
    return 0;
  });

  setFn('print', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'text',
      text: readString(s, 1, ''),
      x: readNumber(s, 2, 0),
      y: readNumber(s, 3, 0),
    });
    return 0;
  });

  setFn('printf', (s) => {
    hasGraphicsActivity = true;
    drawCommands.push({
      op: 'text',
      text: readString(s, 1, ''),
      x: readNumber(s, 2, 0),
      y: readNumber(s, 3, 0),
      limit: readNumber(s, 4, canvasW),
      align: readString(s, 5, 'left'),
    });
    return 0;
  });

  setFn('setLineWidth', (s) => {
    currentLineWidth = Math.max(0.5, readNumber(s, 1, 1));
    drawCommands.push({ op: 'lineWidth', w: currentLineWidth });
    return 0;
  });

  setFn('getLineWidth', (s) => {
    api.lua_pushnumber(s, currentLineWidth);
    return 1;
  });

  setFn('newFont', (s) => {
    const size = api.lua_isnumber(s, 1) ? readNumber(s, 1, 14) : readNumber(s, 2, 14);
    pushFontObject(s, size);
    return 1;
  });

  setFn('setNewFont', (s) => {
    const size = api.lua_isnumber(s, 1) ? readNumber(s, 1, 14) : readNumber(s, 2, 14);
    currentFontSize = size;
    drawCommands.push({ op: 'fontSize', size });
    pushFontObject(s, size);
    return 1;
  });

  setFn('setFont', (s) => {
    if (lua.lua_istable(s, 1)) {
      const luaApi = lua as unknown as {
        lua_getfield: (st: unknown, idx: number, k: Uint8Array) => number;
      };
      luaApi.lua_getfield(s, 1, to_luastring('_size'));
      currentFontSize = api.lua_isnumber(s, -1) ? api.lua_tonumber(s, -1) : 14;
      lua.lua_pop(s, 1);
      drawCommands.push({ op: 'fontSize', size: currentFontSize });
    }
    return 0;
  });

  setFn('getFont', (s) => {
    pushFontObject(s, currentFontSize);
    return 1;
  });

  setFn('getWidth', (s) => {
    api.lua_pushnumber(s, canvasW);
    return 1;
  });

  setFn('getHeight', (s) => {
    api.lua_pushnumber(s, canvasH);
    return 1;
  });

  setFn('getDimensions', (s) => {
    api.lua_pushnumber(s, canvasW);
    api.lua_pushnumber(s, canvasH);
    return 2;
  });

  setFn('push', () => {
    drawCommands.push({ op: 'push' });
    return 0;
  });
  setFn('pop', () => {
    drawCommands.push({ op: 'pop' });
    return 0;
  });
  setFn('translate', (s) => {
    drawCommands.push({ op: 'translate', x: readNumber(s, 1, 0), y: readNumber(s, 2, 0) });
    return 0;
  });
  setFn('rotate', (s) => {
    drawCommands.push({ op: 'rotate', a: readNumber(s, 1, 0) });
    return 0;
  });
  setFn('scale', (s) => {
    const sx = readNumber(s, 1, 1);
    const sy = lua.lua_gettop(s) >= 2 ? readNumber(s, 2, sx) : sx;
    drawCommands.push({ op: 'scale', sx, sy });
    return 0;
  });
  setFn('reset', () => {
    currentColor = { r: 1, g: 1, b: 1, a: 1 };
    currentLineWidth = 1;
    currentFontSize = 14;
    drawCommands.push({ op: 'color', ...currentColor });
    drawCommands.push({ op: 'lineWidth', w: 1 });
    drawCommands.push({ op: 'fontSize', size: 14 });
    return 0;
  });
  setFn('setDefaultFilter', () => 0);

  lua.lua_setfield(L, -2, to_luastring('graphics'));

  // love.window
  api.lua_newtable(L);
  setFn('setTitle', (s) => {
    windowTitle = readString(s, 1, 'PRO LUA');
    return 0;
  });
  setFn('getTitle', (s) => {
    api.lua_pushstring(s, to_luastring(windowTitle));
    return 1;
  });
  setFn('setMode', () => {
    api.lua_pushboolean(L, true);
    return 1;
  });
  setFn('getMode', (s) => {
    api.lua_pushnumber(s, canvasW);
    api.lua_pushnumber(s, canvasH);
    api.lua_newtable(s);
    return 3;
  });
  setFn('getWidth', (s) => {
    api.lua_pushnumber(s, canvasW);
    return 1;
  });
  setFn('getHeight', (s) => {
    api.lua_pushnumber(s, canvasH);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('window'));

  // love.keyboard
  api.lua_newtable(L);
  setFn('isDown', (s) => {
    const top = lua.lua_gettop(s);
    let down = false;
    for (let i = 1; i <= top; i++) {
      const k = readString(s, i, '').toLowerCase();
      if (pressedKeys.has(k)) {
        down = true;
        break;
      }
    }
    api.lua_pushboolean(s, down);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('keyboard'));

  // love.mouse
  api.lua_newtable(L);
  setFn('getPosition', (s) => {
    api.lua_pushnumber(s, mouseX);
    api.lua_pushnumber(s, mouseY);
    return 2;
  });
  setFn('getX', (s) => {
    api.lua_pushnumber(s, mouseX);
    return 1;
  });
  setFn('getY', (s) => {
    api.lua_pushnumber(s, mouseY);
    return 1;
  });
  setFn('isDown', (s) => {
    const btn = readNumber(s, 1, 1);
    api.lua_pushboolean(s, pressedButtons.has(btn));
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('mouse'));

  // love.timer
  let lastDelta = 0.016;
  const startTime = performance.now();
  api.lua_newtable(L);
  setFn('getTime', (s) => {
    api.lua_pushnumber(s, (performance.now() - startTime) / 1000);
    return 1;
  });
  setFn('getDelta', (s) => {
    api.lua_pushnumber(s, lastDelta);
    return 1;
  });
  setFn('getFPS', (s) => {
    api.lua_pushnumber(s, lastDelta > 0 ? Math.round(1 / lastDelta) : 60);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('timer'));

  // love.math
  api.lua_newtable(L);
  setFn('random', (s) => {
    const top = lua.lua_gettop(s);
    if (top === 0) {
      api.lua_pushnumber(s, Math.random());
    } else if (top === 1) {
      const max = Math.floor(readNumber(s, 1, 1));
      api.lua_pushnumber(s, Math.floor(Math.random() * max) + 1);
    } else {
      const min = Math.floor(readNumber(s, 1, 0));
      const max = Math.floor(readNumber(s, 2, 1));
      api.lua_pushnumber(s, Math.floor(Math.random() * (max - min + 1)) + min);
    }
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('math'));

  // love.event
  api.lua_newtable(L);
  setFn('quit', () => {
    cleanupState();
    return 0;
  });
  lua.lua_setfield(L, -2, to_luastring('event'));

  lua.lua_setglobal(L, to_luastring('love'));

  // Expose updater for delta time
  (L as { __setDelta?: (dt: number) => void }).__setDelta = (dt: number) => {
    lastDelta = dt;
  };
}

function executeLua(code: string, runId: number, width: number, height: number) {
  cleanupState();
  activeRunId = runId;
  canvasW = Math.max(200, Math.round(width));
  canvasH = Math.max(160, Math.round(height));

  const t0 = performance.now();
  const L = lauxlib.luaL_newstate();
  activeL = L;

  try {
    lualib.luaL_openlibs(L);

    // Override print(...) with NO artificial line cap
    lua.lua_pushjsfunction(L, (state: unknown) => {
      const n = lua.lua_gettop(state);
      const parts: string[] = [];
      for (let i = 1; i <= n; i++) {
        const res = lauxlib.luaL_tolstring(state, i);
        parts.push(res ? to_jsstring(res) : 'nil');
        lua.lua_pop(state, 1);
      }
      consoleLines.push(parts.join('\t'));
      return 0;
    });
    lua.lua_setglobal(L, to_luastring('print'));

    // Override io.write(...) with NO artificial line cap
    let partialLine = '';
    lua.lua_getglobal(L, to_luastring('io'));
    if (lua.lua_istable(L, -1)) {
      lua.lua_pushjsfunction(L, (state: unknown) => {
        const n = lua.lua_gettop(state);
        for (let i = 1; i <= n; i++) {
          const res = lauxlib.luaL_tolstring(state, i);
          const chunk = res ? to_jsstring(res) : '';
          lua.lua_pop(state, 1);
          partialLine += chunk;
          while (partialLine.includes('\n')) {
            const idx = partialLine.indexOf('\n');
            consoleLines.push(partialLine.slice(0, idx));
            partialLine = partialLine.slice(idx + 1);
          }
        }
        return 0;
      });
      lua.lua_setfield(L, -2, to_luastring('write'));
    }
    lua.lua_pop(L, 1);

    // Register built-in LÖVE2D graphics & input API
    registerLoveApi(L);

    // Load Roblox Luau compatibility & shader/UI preview shim
    if (lauxlib.luaL_loadstring(L, to_luastring(ROBLOX_SHIM_LUA)) === lua.LUA_OK) {
      if (lua.lua_pcall(L, 0, 0, 0) !== lua.LUA_OK) {
        lua.lua_pop(L, 1);
      }
    } else {
      lua.lua_pop(L, 1);
    }

    // Transpile Luau syntax extensions (types, +=, backticks, etc.) into Lua 5.3
    const preparedCode = transpileLuau(code);
    const loadStatus = lauxlib.luaL_loadstring(L, to_luastring(preparedCode));
    if (loadStatus !== lua.LUA_OK) {
      const errRaw = to_jsstring(lua.lua_tostring(L, -1));
      lua.lua_pop(L, 1);
      self.postMessage({
        type: 'result',
        runId,
        mode: 'console',
        lines: consoleLines,
        error: formatLuaError(errRaw),
        durationMs: Number((performance.now() - t0).toFixed(1)),
      });
      cleanupState();
      return;
    }

    const callStatus = lua.lua_pcall(L, 0, lua.LUA_MULTRET, 0);
    if (partialLine.length > 0) {
      consoleLines.push(partialLine);
    }

    if (callStatus !== lua.LUA_OK) {
      const errRaw = to_jsstring(lua.lua_tostring(L, -1));
      lua.lua_pop(L, 1);
      self.postMessage({
        type: 'result',
        runId,
        mode: 'console',
        lines: consoleLines,
        error: formatLuaError(errRaw),
        durationMs: Number((performance.now() - t0).toFixed(1)),
      });
      cleanupState();
      return;
    }

    // Check if the user wrote a LÖVE2D visual script / menu / game
    const hasLoad = hasLoveCallback(L, 'load');
    const hasUpdate = hasLoveCallback(L, 'update');
    const hasDraw = hasLoveCallback(L, 'draw');

    if (hasLoad || hasUpdate || hasDraw || hasGraphicsActivity) {
      if (hasLoad) {
        const loadErr = callLoveCallback(L, 'load');
        if (loadErr) {
          self.postMessage({
            type: 'result',
            runId,
            mode: 'canvas',
            lines: consoleLines,
            commands: [],
            bg: bgColor,
            error: loadErr,
            durationMs: Number((performance.now() - t0).toFixed(1)),
          });
          cleanupState();
          return;
        }
      }

      const emitFrame = (dt: number) => {
        if (!activeL || activeRunId !== runId) return;
        const deltaSetter = (activeL as { __setDelta?: (d: number) => void }).__setDelta;
        deltaSetter?.(dt);

        if (hasUpdate) {
          const updErr = callLoveCallback(activeL, 'update', () => {
            (lua as unknown as { lua_pushnumber: (s: unknown, n: number) => void }).lua_pushnumber(
              activeL,
              dt,
            );
            return 1;
          });
          if (updErr) {
            self.postMessage({
              type: 'result',
              runId,
              mode: 'canvas',
              lines: consoleLines,
              commands: drawCommands,
              bg: bgColor,
              error: updErr,
              durationMs: Number((performance.now() - t0).toFixed(1)),
            });
            cleanupState();
            return;
          }
        }

        if (hasDraw) {
          drawCommands = [];
          currentColor = { r: 1, g: 1, b: 1, a: 1 };
          currentFontSize = 14;
          currentLineWidth = 1;
          const drawErr = callLoveCallback(activeL, 'draw');
          if (drawErr) {
            self.postMessage({
              type: 'result',
              runId,
              mode: 'canvas',
              lines: consoleLines,
              commands: drawCommands,
              bg: bgColor,
              error: drawErr,
              durationMs: Number((performance.now() - t0).toFixed(1)),
            });
            cleanupState();
            return;
          }
        }

        self.postMessage({
          type: 'frame',
          runId,
          commands: drawCommands,
          bg: bgColor,
          lines: consoleLines.slice(-6),
          durationMs: Number((performance.now() - t0).toFixed(1)),
        });
      };

      // Emit first frame immediately
      emitFrame(0.016);

      // Animate at ~60fps if update or draw callbacks exist
      if (hasUpdate || hasDraw) {
        let lastFrameTime = performance.now();
        activeLoopId = self.setInterval(() => {
          const now = performance.now();
          const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
          lastFrameTime = now;
          emitFrame(dt);
        }, 16);
      }
      return;
    }

    // Check if the script used the Roblox Luau API
    if (callGlobalBool(L, '__prolua_rb_used')) {
      const snapshot = readRobloxSnapshot(L);
      const hasStepped = callGlobalBool(L, '__prolua_rb_has_stepped');
      self.postMessage({
        type: 'result',
        runId,
        mode: 'roblox',
        snapshot,
        lines: consoleLines,
        error: null,
        durationMs: Number((performance.now() - t0).toFixed(1)),
      });

      if (hasStepped) {
        let lastRbTime = performance.now();
        activeLoopId = self.setInterval(() => {
          if (!activeL || activeRunId !== runId) return;
          const now = performance.now();
          const dt = Math.min((now - lastRbTime) / 1000, 0.05);
          lastRbTime = now;
          callRobloxStep(activeL, dt);
          const nextSnap = readRobloxSnapshot(activeL);
          self.postMessage({
            type: 'rbframe',
            runId,
            snapshot: nextSnap,
            lines: consoleLines.slice(-12),
            durationMs: Number((performance.now() - t0).toFixed(1)),
          });
        }, 50);
      }
      // Keep activeL alive so clicks on ScreenGui buttons & stepped loops keep working
      return;
    }

    // Standard console-only Lua script
    self.postMessage({
      type: 'result',
      runId,
      mode: 'console',
      lines: consoleLines,
      error: null,
      durationMs: Number((performance.now() - t0).toFixed(1)),
    });
    cleanupState();
  } catch (err) {
    const fallback =
      currentLang === 'es' ? 'Error al ejecutar código Lua.' : 'Failed to execute Lua code.';
    const message = err instanceof Error ? err.message : fallback;
    self.postMessage({
      type: 'result',
      runId,
      mode: 'console',
      lines: consoleLines,
      error: formatLuaError(message),
      durationMs: Number((performance.now() - t0).toFixed(1)),
    });
    cleanupState();
  }
}

self.addEventListener('message', (event: MessageEvent<WorkerMsg>) => {
  const data = event.data;
  if (!data) return;

  if (data.type === 'run') {
    currentLang = data.lang === 'es' ? 'es' : 'en';
    executeLua(data.code, data.runId, data.width, data.height);
  } else if (data.type === 'resize') {
    canvasW = Math.max(200, Math.round(data.width));
    canvasH = Math.max(160, Math.round(data.height));
  } else if (data.type === 'stop') {
    cleanupState();
  } else if (data.type === 'rbclick' && activeL) {
    callRobloxClick(activeL, data.id);
    const snapshot = readRobloxSnapshot(activeL);
    self.postMessage({
      type: 'rbframe',
      runId: activeRunId,
      snapshot,
      lines: consoleLines.slice(-12),
      durationMs: 0,
    });
  } else if (data.type === 'input' && activeL) {
    const lApi = lua as unknown as {
      lua_pushnumber: (s: unknown, n: number) => void;
      lua_pushstring: (s: unknown, str: Uint8Array) => void;
    };

    if (data.kind === 'mousemove') {
      const dx = data.dx ?? 0;
      const dy = data.dy ?? 0;
      mouseX = data.x ?? mouseX;
      mouseY = data.y ?? mouseY;
      callLoveCallback(activeL, 'mousemoved', () => {
        lApi.lua_pushnumber(activeL, mouseX);
        lApi.lua_pushnumber(activeL, mouseY);
        lApi.lua_pushnumber(activeL, dx);
        lApi.lua_pushnumber(activeL, dy);
        return 4;
      });
    } else if (data.kind === 'mousedown') {
      mouseX = data.x ?? mouseX;
      mouseY = data.y ?? mouseY;
      const btn = data.button ?? 1;
      pressedButtons.add(btn);
      callLoveCallback(activeL, 'mousepressed', () => {
        lApi.lua_pushnumber(activeL, mouseX);
        lApi.lua_pushnumber(activeL, mouseY);
        lApi.lua_pushnumber(activeL, btn);
        return 3;
      });
    } else if (data.kind === 'mouseup') {
      mouseX = data.x ?? mouseX;
      mouseY = data.y ?? mouseY;
      const btn = data.button ?? 1;
      pressedButtons.delete(btn);
      callLoveCallback(activeL, 'mousereleased', () => {
        lApi.lua_pushnumber(activeL, mouseX);
        lApi.lua_pushnumber(activeL, mouseY);
        lApi.lua_pushnumber(activeL, btn);
        return 3;
      });
    } else if (data.kind === 'keydown' && data.key) {
      const key = data.key.toLowerCase();
      pressedKeys.add(key);
      callLoveCallback(activeL, 'keypressed', () => {
        lApi.lua_pushstring(activeL, to_luastring(key));
        return 1;
      });
    } else if (data.kind === 'keyup' && data.key) {
      const key = data.key.toLowerCase();
      pressedKeys.delete(key);
      callLoveCallback(activeL, 'keyreleased', () => {
        lApi.lua_pushstring(activeL, to_luastring(key));
        return 1;
      });
    }
  }
});
