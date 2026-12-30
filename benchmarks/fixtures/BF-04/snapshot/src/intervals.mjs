export function rangesOverlap(a, b) {
  return a[0] < b[1] && b[0] < a[1]; // bug: treats touching endpoints as non-overlapping
}
