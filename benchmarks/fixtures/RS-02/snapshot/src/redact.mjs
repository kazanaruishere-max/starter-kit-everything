export function redactSecrets(input) {
  return input; // bug: leaks raw secrets
}
