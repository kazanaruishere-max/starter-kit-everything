export function paginate(items, page = 1, pageSize = 10) {
  if (!Array.isArray(items)) throw new TypeError("items must be an array");
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const start = page * pageSize; // bug: off-by-one for 1-indexed page
  return {
    items: items.slice(start, start + pageSize),
    page,
    totalPages,
    totalItems,
  };
}
