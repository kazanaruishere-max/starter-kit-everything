export function mergeConfig(base, override) {
  const out = base; // bug: mutates caller object
  for (const [k, v] of Object.entries(override ?? {})) {
    out[k] = v;
  }
  return out;
}
