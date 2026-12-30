export function createStore(initialItems = []) {
  const items = new Map();
  for (const item of initialItems) {
    items.set(item.id, { ...item });
  }
  return {
    list() {
      return [...items.values()].map((x) => ({ ...x }));
    },
    get(id) {
      const item = items.get(id);
      return item ? { ...item } : null;
    },
    update(id, patch) {
      const cur = items.get(id);
      if (!cur) return null;
      const next = { ...cur, ...patch, id: cur.id, ownerId: cur.ownerId };
      items.set(id, next);
      return { ...next };
    },
    remove(id) {
      return items.delete(id);
    },
  };
}
