// Language adapter registry (zero runtime dependencies, ESM).
// Uniform adapter contract:
//   { name: string, extensions: string[], extract(content, relPath): { imports, exports, internalFunctions } }

import { extname } from "node:path";
import { astroAdapter } from "./astro.mjs";
import { cppAdapter } from "./cpp.mjs";
import { genericAdapter } from "./generic.mjs";
import { goAdapter } from "./go.mjs";
import { jsTsAdapter } from "./js-ts.mjs";
import { pythonAdapter } from "./python.mjs";
import { rustAdapter } from "./rust.mjs";

export const ADAPTERS = Object.freeze([
  jsTsAdapter,
  astroAdapter,
  pythonAdapter,
  goAdapter,
  rustAdapter,
  cppAdapter,
]);

const ADAPTER_BY_EXT = new Map();
for (const adapter of ADAPTERS) {
  for (const ext of adapter.extensions) {
    ADAPTER_BY_EXT.set(ext.toLowerCase(), adapter);
  }
}

export function getAdapterForFile(relPath) {
  const ext = extname(relPath).toLowerCase();
  return ADAPTER_BY_EXT.get(ext) ?? genericAdapter;
}

/**
 * Public adapter helper: selects the language adapter for `relPath` and runs extraction.
 * Kept exported as part of the adapter contract for tests and future P1 extensions.
 */
export function extractWithAdapter(content, relPath) {
  const adapter = getAdapterForFile(relPath);
  return {
    adapter: adapter.name,
    ...adapter.extract(content, relPath),
  };
}
