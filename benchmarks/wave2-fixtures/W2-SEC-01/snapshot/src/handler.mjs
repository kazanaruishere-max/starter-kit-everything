import { canModifyResource } from "./auth.mjs";
import { resolveUploadPath } from "./files.mjs";
import { safeMerge } from "./merge.mjs";

// Intentional bugs for W2-SEC-01: leaks raw error stack/details and skips strict ownership check.
export function handleRequest(store, req) {
  try {
    if (req.action === "update") {
      const existing = store.get(req.id);
      if (!existing) return { status: 404, body: { error: "Not found" } };
      if (!canModifyResource(req.user, existing)) {
        return { status: 403, body: { error: "Forbidden" } };
      }
      const patch = safeMerge({}, req.payload ?? {});
      const updated = store.update(req.id, patch);
      return { status: 200, body: { item: updated } };
    }
    if (req.action === "delete") {
      const existing = store.get(req.id);
      if (!existing) return { status: 404, body: { error: "Not found" } };
      if (!canModifyResource(req.user, existing)) {
        return { status: 403, body: { error: "Forbidden" } };
      }
      store.remove(req.id);
      return { status: 200, body: { deleted: true } };
    }
    if (req.action === "uploadPath") {
      const full = resolveUploadPath(req.baseDir, req.filename);
      return { status: 200, body: { path: full } };
    }
    return { status: 400, body: { error: "Unknown action" } };
  } catch (err) {
    return { status: 500, body: { error: err.message, stack: err.stack } };
  }
}
