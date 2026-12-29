// Astro component/page language adapter (zero runtime dependencies, ESM).
// Extracts relative imports from frontmatter (`--- ... ---`) and `<script>` blocks.

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";
import { jsTsAdapter } from "./js-ts.mjs";

const FRONTMATTER_RE = /^\uFEFF?\s*---\r?\n([\s\S]*?)\r?\n---/;
const SCRIPT_TAG_RE = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const SCRIPT_SRC_RE = /\bsrc\s*=\s*["']([^"']+)["']/i;
const DYNAMIC_IMPORT_RE = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

export const astroAdapter = Object.freeze({
  name: "astro",
  extensions: Object.freeze([".astro"]),
  extract(content, relPath) {
    const imports = new Set();
    const exports = new Set();
    const internalFunctions = new Set();

    const blocks = [];
    const fmMatch = content.match(FRONTMATTER_RE);
    if (fmMatch) {
      blocks.push(fmMatch[1]);
    }
    for (const m of content.matchAll(SCRIPT_TAG_RE)) {
      const attrs = m[1] ?? "";
      const body = m[2] ?? "";
      const srcMatch = attrs.match(SCRIPT_SRC_RE);
      if (srcMatch && (srcMatch[1].startsWith("./") || srcMatch[1].startsWith("../"))) {
        imports.add(srcMatch[1]);
      }
      if (body.trim()) {
        blocks.push(body);
      }
    }

    for (const block of blocks) {
      const res = jsTsAdapter.extract(block, relPath);
      for (const imp of res.imports) imports.add(imp);
      for (const exp of res.exports) exports.add(exp);
      for (const fn of res.internalFunctions) internalFunctions.add(fn);
      for (const m of block.matchAll(DYNAMIC_IMPORT_RE)) {
        imports.add(m[1]);
      }
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: sortAndCap(internalFunctions, MAX_SYMBOLS_PER_FILE),
    };
  },
});
