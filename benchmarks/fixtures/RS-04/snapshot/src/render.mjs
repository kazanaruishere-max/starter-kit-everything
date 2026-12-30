export function renderGreeting(name) {
  return "<p>Hello, " + name + "</p>"; // bug: unescaped HTML (XSS)
}
