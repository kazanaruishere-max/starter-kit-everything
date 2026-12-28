// Generic fallback language adapter (zero runtime dependencies, ESM).
// Implements the uniform adapter contract: { name, extensions, extract(content, relPath) }.

export const MAX_IMPORTS_PER_FILE = 40;
export const MAX_SYMBOLS_PER_FILE = 30;

export function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortAndCap(set, limit) {
  return [...set].sort(compareStrings).slice(0, limit);
}

export const genericAdapter = Object.freeze({
  name: "generic",
  extensions: Object.freeze([]),
  extract(_content, _relPath) {
    return {
      imports: [],
      exports: [],
      internalFunctions: [],
    };
  },
});
