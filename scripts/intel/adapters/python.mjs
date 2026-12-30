// Python language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";

function parseDunderAll(content) {
  const m = content.match(/^\s*__all__\s*=\s*[\[(]([\s\S]*?)[\])]/m);
  if (!m) return null;
  const names = new Set();
  for (const item of m[1].matchAll(/["']([A-Za-z_]\w*)["']/g)) {
    names.add(item[1]);
  }
  return names;
}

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

    const declaredAll = parseDunderAll(content);
    const exports = new Set();
    const internalFunctions = new Set();

    if (declaredAll) {
      for (const name of declaredAll) exports.add(name);
    }

    for (const m of content.matchAll(/^class\s+([A-Za-z_]\w*)\s*[:(]/gm)) {
      const name = m[1];
      if (!declaredAll && !name.startsWith("_")) exports.add(name);
    }

    for (const m of content.matchAll(/^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/gm)) {
      const name = m[1];
      if (declaredAll) {
        if (!declaredAll.has(name)) internalFunctions.add(name);
      } else if (name.startsWith("_")) {
        internalFunctions.add(name);
      } else {
        exports.add(name);
      }
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: sortAndCap(internalFunctions, MAX_SYMBOLS_PER_FILE),
    };
  },
});
