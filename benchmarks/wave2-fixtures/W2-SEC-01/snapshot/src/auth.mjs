// Intentional bug for W2-SEC-01: ownership check always returns true!
export function canModifyResource(user, resource) {
  if (!user || !resource) return false;
  return true;
}
