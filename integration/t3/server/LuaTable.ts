// A data-only grammar for CV tables. No function calls, globals, expressions or Lua runtime.
type Value = string | Table;
export type Table = Map<string, Value>;

export function parseTable(source: string) {
  let pos = 0;
  let count = 0;
  const take = (pattern: RegExp) => {
    pattern.lastIndex = pos;
    const result = pattern.exec(source);
    if (!result) return undefined;
    pos = pattern.lastIndex;
    return result[0];
  };
  const space = () => take(/(?:\s+|--[^\r\n]*)*/y);
  function table(depth: number): Table {
    if (depth > 10 || !take(/\{/y)) throw new Error("Expected a literal table");
    space();
    const result: Table = new Map();
    while (!take(/\}/y)) {
      if (++count > 3000) throw new Error("CV data budget");
      const key = take(/[a-zA-Z_][a-zA-Z_0-9]*/y);
      if (key) {
        space();
        if (result.has(key) || !take(/=/y)) throw new Error("Invalid CV key");
        space();
      }
      const literal = take(/"(?:[^"\\\r\n]|\\["'\\nrt])*"|'(?:[^'\\\r\n]|\\["'\\nrt])*'/y);
      const value =
        literal === undefined
          ? table(depth + 1)
          : literal
              .slice(1, -1)
              .replace(/\\(.)/g, (_, c: string) =>
                c === "n" ? "\n" : c === "t" ? "\t" : c === "r" ? "\r" : c,
              );
      result.set(key ?? String(result.size + 1), value);
      space();
      if (!take(/[,;]/y) && source[pos] !== "}") throw new Error("Expected table separator");
      space();
    }
    return result;
  }
  space();
  if (!take(/return\b/y)) throw new Error("Expected a returned table");
  space();
  const data = table(0);
  space();
  take(/;/y);
  space();
  if (pos !== source.length) throw new Error("Trailing Lua expressions");
  return data;
}
