// Go language adapter (zero runtime dependencies, ESM).

import { MAX_IMPORTS_PER_FILE, sortAndCap } from "./generic.mjs";

export const goAdapter = Object.freeze({
  name: "go",
  extensions: Object.freeze([".go"]),
  extract(content, _relPath) {
    const imports = new Set();
    // Single-line imports: import "pkg" or import alias "pkg"
    for (const m of content.matchAll(/^\s*import\s+(?:[A-Za-z_.]\w*\s+)?"([^"]+)"/gm)) {
      imports.add(m[1]);
    }
    // Grouped import blocks: import ( ... ) with optional alias / _ / . and // comments
    for (const block of content.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) {
      for (const rawLine of block[1].split(/\r?\n/)) {
        const line = rawLine.replace(/\/\/.*$/, "").trim();
        if (!line) continue;
        const m = line.match(/^(?:[A-Za-z_.]\w*\s+)?"([^"]+)"/);
        if (m) imports.add(m[1]);
      }
    }
    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: [],
      internalFunctions: [],
    };
  },
});
