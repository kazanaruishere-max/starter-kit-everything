// Python language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";

export const pythonAdapter = Object.freeze({
  name: "python",
  extensions: Object.freeze([".py"]),
  extract(content, _relPath) {
    const imports = new Set();
    for (const m of content.matchAll(/^\s*from\s+([.\w]+)\s+import\s+/gm)) {
      imports.add(m[1]);
    }
    for (const m of content.matchAll(/^\s*import\s+([\w.]+)/gm)) {
      imports.add(m[1]);
    }

    const exports = new Set();
    for (const m of content.matchAll(/^(?:def|class)\s+([A-Za-z]\w*)\s*[:(]/gm)) {
      exports.add(m[1]);
    }

    const internalFunctions = new Set();
    for (const m of content.matchAll(/^(?:async\s+)?def\s+([A-Za-z]\w*)\s*\(/gm)) {
      if (!exports.has(m[1]) && !m[1].startsWith("_")) internalFunctions.add(m[1]);
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: sortAndCap(internalFunctions, MAX_SYMBOLS_PER_FILE),
    };
  },
});
