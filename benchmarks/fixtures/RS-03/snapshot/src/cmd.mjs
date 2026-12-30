export function buildCommand(file, args = []) {
  return file + " " + args.join(" "); // bug: shell injection risk
}
