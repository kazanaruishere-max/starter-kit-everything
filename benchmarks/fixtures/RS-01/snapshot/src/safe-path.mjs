import { resolve } from "node:path";

export function resolveSafePath(root, userPath) {
  const full = resolve(root, userPath);
  if (!full.startsWith(resolve(root))) { // bug: prefix confusion & missing NUL check
    throw new Error("Path escapes root");
  }
  return full;
}
