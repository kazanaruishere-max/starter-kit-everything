// Isolated CLI command handler for `ske hooks` (Node >=18, ESM, zero deps).
// Extracted from scripts/ske.mjs to keep the entrypoint lean without circular imports.

import { spawnSync } from "node:child_process";

export function runHooks(root, install) {
  if (install) {
    const r = spawnSync("git", ["config", "core.hooksPath", "hooks"], { cwd: root, stdio: "inherit" });
    if (r.status !== 0) {
      console.error("hooks: git config failed (is this a git repo?)");
      return 2;
    }
    console.log("hooks: installed core.hooksPath=hooks");
  }
  const r = spawnSync("git", ["config", "--get", "core.hooksPath"], { cwd: root, encoding: "utf8" });
  console.log(`hooks: core.hooksPath=${(r.stdout ?? "").trim() || "(unset)"}`);
  return 0;
}
