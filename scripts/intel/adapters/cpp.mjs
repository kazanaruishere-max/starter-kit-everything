// C / C++ language adapter (zero runtime dependencies, ESM).
// Regex-based lightweight extraction; does not replace clangd/full AST parsing.

import { MAX_IMPORTS_PER_FILE, MAX_SYMBOLS_PER_FILE, sortAndCap } from "./generic.mjs";

const CPP_KEYWORDS = new Set([
  "if", "for", "while", "switch", "catch", "return", "else", "do",
  "sizeof", "alignof", "decltype", "typeof", "delete", "new",
  "class", "struct", "enum", "namespace", "using", "typedef",
  "template", "static_assert",
]);

function stripComments(content) {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/\/\/[^\n]*/g, "");
}

export const cppAdapter = Object.freeze({
  name: "cpp",
  extensions: Object.freeze([".c", ".cc", ".cpp", ".cxx", ".h", ".hh", ".hpp", ".hxx"]),
  extract(content, _relPath) {
    const cleaned = stripComments(String(content ?? ""));
    const imports = new Set();
    const systemImports = new Set();

    for (const m of cleaned.matchAll(/^\s*#\s*include\s*"([^"]+)"/gm)) {
      imports.add(m[1].trim());
    }
    for (const m of cleaned.matchAll(/^\s*#\s*include\s*<([^>]+)>/gm)) {
      systemImports.add(m[1].trim());
    }

    const exports = new Set();
    const internalFunctions = new Set();

    for (const m of cleaned.matchAll(/^\s*(?:template\s*<[^>]*>\s*)?(?:class|struct)\s+(?:alignas\([^)]*\)\s+)?([A-Za-z_]\w*)\s*(?:final\s*)?(?::|\{)/gm)) {
      exports.add(m[1]);
    }

    // Match top-level and class-body function declarations/definitions.
    const fnRe = /^\s*(static\s+)?(?:(?:inline|virtual|constexpr|consteval|explicit|extern|friend)\s+)*(?:[\w:*&<>]+\s+)+(?:[A-Za-z_]\w*::)?([A-Za-z_]\w*)\s*\([^;{}]*\)\s*(?:const\s*)?(?:noexcept\s*)?(?:override\s*)?(?:final\s*)?(?:=\s*(?:default|delete|0)\s*)?(?:\{|;)/gm;
    for (const m of cleaned.matchAll(fnRe)) {
      const isStatic = Boolean(m[1]);
      const name = m[2];
      if (!name || CPP_KEYWORDS.has(name) || exports.has(name)) continue;
      if (isStatic) {
        internalFunctions.add(name);
      } else {
        exports.add(name);
      }
    }

    return {
      imports: sortAndCap(imports, MAX_IMPORTS_PER_FILE),
      systemImports: sortAndCap(systemImports, MAX_IMPORTS_PER_FILE),
      exports: sortAndCap(exports, MAX_SYMBOLS_PER_FILE),
      internalFunctions: sortAndCap(internalFunctions, MAX_SYMBOLS_PER_FILE),
    };
  },
});
