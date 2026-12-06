import { isDeepStrictEqual } from "node:util";
export interface Difference {
  path: string;
  groupPath: string;
  kind: string;
  expected: unknown;
  actual: unknown;
}
const render = (tokens: (string | number)[], group = false) =>
  "$" +
  tokens
    .map((t) =>
      typeof t === "number" ? `[${group ? "*" : t}]` : `[${JSON.stringify(t)}]`,
    )
    .join("");
export function difference(
  expected: unknown,
  actual: unknown,
  tokens: (string | number)[] = [],
): Difference | null {
  if (isDeepStrictEqual(expected, actual)) return null;
  const found = (kind: string, e = expected, a = actual): Difference => ({
    path: render(tokens),
    groupPath: render(tokens, true),
    kind,
    expected: e === undefined ? "<missing>" : e,
    actual: a === undefined ? "<missing>" : a,
  });
  if (
    expected === null ||
    actual === null ||
    typeof expected !== "object" ||
    typeof actual !== "object"
  )
    return found(typeof expected === typeof actual ? "value" : "type");
  if (Array.isArray(expected) !== Array.isArray(actual)) return found("type");
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (expected.length !== actual.length)
      return found("length", expected.length, actual.length);
    for (let i = 0; i < expected.length; i++) {
      const d = difference(expected[i], actual[i], [...tokens, i]);
      if (d) return d;
    }
  } else {
    const e = expected as Record<string, unknown>,
      a = actual as Record<string, unknown>;
    for (const key of [
      ...new Set([...Object.keys(e), ...Object.keys(a)]),
    ].sort()) {
      if (!Object.hasOwn(e, key) || !Object.hasOwn(a, key))
        return {
          path: render([...tokens, key]),
          groupPath: render([...tokens, key], true),
          kind: "missing-key",
          expected: Object.hasOwn(e, key),
          actual: Object.hasOwn(a, key),
        };
      const d = difference(e[key], a[key], [...tokens, key]);
      if (d) return d;
    }
  }
  return found("value");
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export function groupDifferences(
  items: { target: string; caseId: string; difference: Difference }[],
) {
  const groups = new Map<
    string,
    { target: string; path: string; kind: string; cases: string[] }
  >();
  for (const item of items) {
    const { groupPath: path, kind } = item.difference;
    const key = JSON.stringify([item.target, path, kind]);
    let group = groups.get(key);
    if (!group) {
      group = { target: item.target, path, kind, cases: [] };
      groups.set(key, group);
    }
    group.cases.push(item.caseId);
  }
  return [...groups.values()];
}
