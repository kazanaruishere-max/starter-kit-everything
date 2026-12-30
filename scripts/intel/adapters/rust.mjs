// Rust language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";

export const rustAdapter = Object.freeze({
  name: "rust",
  extensions: Object.freeze([".rs"]),
  extract(content, _relPath) {
    const imports = new Set();
    for (const m of content.matchAll(/^\s*use\s+([^;\s]+)/gm)) {
      imports.add(m[1]);
    }
    for (const m of content.matchAll(/^\s*(?:pub\s+)?mod\s+(\w+)\s*;/gm)) {
      imports.add(`mod:${m[1]}`);
    }

    const exports = new Set();
    for (const m of content.matchAll(/^\s*pub(?:\([^)]*\))?\s+(?:async\s+|unsafe\s+|const\s+)?(?:fn|struct|enum|trait|mod)\s+([A-Za-z_]\w*)/gm)) {
      exports.add(m[1]);
    }
    for (const m of content.matchAll(/#\[\s*pyfunction[^\]]*\]\s*(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/g)) {
      exports.add(m[1]);
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: [],
    };
  },
});
