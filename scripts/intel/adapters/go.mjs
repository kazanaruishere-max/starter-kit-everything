// Go language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, sortAndCap } from "./generic.mjs";

export const goAdapter = Object.freeze({
  name: "go",
  extensions: Object.freeze([".go"]),
  extract(content, _relPath) {
    const imports = new Set();
    for (const m of content.matchAll(/^\s*import\s+"([^"]+)"/gm)) {
      imports.add(m[1]);
    }
    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: [],
      internalFunctions: [],
    };
  },
});
