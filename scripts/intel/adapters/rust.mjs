// Rust language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, sortAndCap } from "./generic.mjs";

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
    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: [],
      internalFunctions: [],
    };
  },
});
