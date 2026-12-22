declare module 'fengari-web' {
  export const lua: {
    LUA_OK: number;
    LUA_MULTRET: number;
    LUA_MASKCOUNT: number;
    lua_gettop: (L: unknown) => number;
    lua_pop: (L: unknown, n: number) => void;
    lua_pushjsfunction: (L: unknown, fn: (L: unknown) => number) => void;
    lua_setglobal: (L: unknown, name: Uint8Array) => void;
    lua_getglobal: (L: unknown, name: Uint8Array) => number;
    lua_istable: (L: unknown, idx: number) => boolean;
    lua_setfield: (L: unknown, idx: number, key: Uint8Array) => void;
    lua_sethook: (
      L: unknown,
      fn: (L: unknown) => void,
      mask: number,
      count: number,
    ) => void;
    lua_pcall: (L: unknown, nargs: number, nresults: number, errfunc: number) => number;
    lua_tostring: (L: unknown, idx: number) => Uint8Array;
    lua_close: (L: unknown) => void;
  };
  export const lauxlib: {
    luaL_newstate: () => unknown;
    luaL_loadstring: (L: unknown, code: Uint8Array) => number;
    luaL_tolstring: (L: unknown, idx: number) => Uint8Array | null;
    luaL_error: (L: unknown, fmt: Uint8Array) => number;
  };
  export const lualib: {
    luaL_openlibs: (L: unknown) => void;
  };
  export function to_luastring(str: string): Uint8Array;
  export function to_jsstring(str: Uint8Array): string;
}
