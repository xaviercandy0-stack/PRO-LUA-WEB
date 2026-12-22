import React from 'react';

const LUA_KEYWORDS = new Set([
  'local',
  'function',
  'end',
  'return',
  'for',
  'do',
  'if',
  'then',
  'else',
  'elseif',
  'and',
  'or',
  'not',
  'in',
  'while',
  'repeat',
  'until',
  'true',
  'false',
  'nil',
]);

export function renderLuaLine(line: string, lineIndex: number): React.ReactNode {
  const commentIdx = line.indexOf('--');
  const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : '';

  const tokens = codePart.match(/(".*?"|'.*?'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*\b|\s+|.)/g) ?? [];

  return (
    <span key={lineIndex}>
      {tokens.map((token, idx) => {
        if (
          (token.startsWith('"') && token.endsWith('"')) ||
          (token.startsWith("'") && token.endsWith("'"))
        ) {
          return (
            <span key={idx} className="text-[#a7f3d0]">
              {token}
            </span>
          );
        }
        if (LUA_KEYWORDS.has(token)) {
          return (
            <span key={idx} className="font-medium text-[#34d399]">
              {token}
            </span>
          );
        }
        if (/^\d+(?:\.\d+)?$/.test(token)) {
          return (
            <span key={idx} className="text-[#f4f4f5]">
              {token}
            </span>
          );
        }
        return (
          <span key={idx} className="text-[#d4d4d8]">
            {token}
          </span>
        );
      })}
      {commentPart && <span className="text-[#6b7280]">{commentPart}</span>}
    </span>
  );
}
