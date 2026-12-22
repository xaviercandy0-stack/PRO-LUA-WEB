export interface LuaRunResult {
  lines: string[];
  error: string | null;
  durationMs: number;
}
