export function formatCsvRow(cells) {
  return cells.map((c) => String(c ?? "")).join(",");
}
