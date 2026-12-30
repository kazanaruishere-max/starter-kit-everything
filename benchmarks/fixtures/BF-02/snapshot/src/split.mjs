export function splitEvenly(totalCents, count) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new RangeError("totalCents must be non-negative integer");
  if (!Number.isInteger(count) || count <= 0) throw new RangeError("count must be positive integer");
  const base = Math.floor(totalCents / count);
  return Array(count).fill(base); // bug: drops remainder cents
}
