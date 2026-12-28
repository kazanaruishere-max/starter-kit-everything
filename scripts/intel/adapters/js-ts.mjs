// JavaScript / TypeScript language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";

export const jsTsAdapter = Object.freeze({
  name: "js-ts",
  extensions: Object.freeze([".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx"]),
  extract(content, _relPath) {
    const imports = new Set();
    for (const m of content.matchAll(/(?:^|\n)\s*import\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g)) {
      imports.add(m[1]);
    }
    for (const m of content.matchAll(/(?:^|\n)\s*export\s+[\s\S]*?\s+from\s+["']([^"']+)["']/g)) {
      imports.add(m[1]);
    }
    for (const m of content.matchAll(/\brequire\(\s*["']([^"']+)["']\s*\)/g)) {
      imports.add(m[1]);
    }

    const exports = new Set();
    for (const m of content.matchAll(/^\s*export\s+(?:async\s+)?(?:function|class|const|let|var|interface|type)\s+(\w+)/gm)) {
      exports.add(m[1]);
    }

    const internalFunctions = new Set();
    for (const m of content.matchAll(/^(?:async\s+)?function\s+([A-Za-z_$][\w$]*)\s*\(/gm)) {
      if (!exports.has(m[1])) internalFunctions.add(m[1]);
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: sortAndCap(internalFunctions, MAX_SYMBOLS_PER_FILE),
    };
  },
});
