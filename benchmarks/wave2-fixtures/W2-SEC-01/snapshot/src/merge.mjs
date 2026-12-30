// Intentional bug for W2-SEC-01: vulnerable to prototype pollution (__proto__, constructor, prototype).
export function safeMerge(target, source) {
  const out = { ...target };
  for (const [k, v] of Object.entries(source ?? {})) {
    if (v && typeof v === "object" && !Array.isArray(v)) {
      out[k] = safeMerge(out[k] ?? {}, v);
    } else {
      out[k] = v;
    }
  }
  return out;
}
