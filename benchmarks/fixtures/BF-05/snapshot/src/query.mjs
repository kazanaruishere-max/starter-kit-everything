export function parseQuery(raw) {
  const clean = String(raw ?? "").replace(/^\?/, "");
  if (!clean) return {};
  const out = {};
  for (const part of clean.split("&")) {
    const [k, v = ""] = part.split("=");
    out[decodeURIComponent(k)] = decodeURIComponent(v); // bug: overwrites dup keys & ignores '+'
  }
  return out;
}
