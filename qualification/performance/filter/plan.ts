// JSON Server 89a34a4 semantics. See qualification/json-server/LICENSE.upstream in the repository.
// Plans are local to a single synchronous scan of plain JSON records.
type Row = Record<string, unknown>;
type Predicate = (value: unknown) => boolean;
type Test = {
  kind: string;
  key: string;
  operand?: unknown;
  check?: Predicate;
  children?: Test[];
};
type Oracle = (r: Row, q: Row) => boolean;
const object = (x: unknown): x is Row =>
  typeof x === "object" && x !== null && !Array.isArray(x);

// Retain JS coercion for mixed types and UTF-16 case mapping for strings.
function textTest(method: "includes" | "startsWith" | "endsWith") {
  return (y: unknown): Predicate => {
    // Convert lazily so an unreachable malformed operand cannot throw.
    let needle: string | undefined;
    return (x) =>
      typeof x === "string" &&
      x.toLowerCase()[method]((needle ??= String(y).toLowerCase()));
  };
}
const ops: Record<string, (y: any) => Predicate> = {
  lt: (y) => (x: any) => x < y,
  lte: (y) => (x: any) => x <= y,
  gt: (y) => (x: any) => x > y,
  gte: (y) => (x: any) => x >= y,
  eq: (y) => (x) => x === y,
  ne: (y) => (x) => x !== y,
  in: (y) => (x) => (Array.isArray(y) ? y.some((v) => x === v) : x === y),
  contains: textTest("includes"),
  startsWith: textTest("startsWith"),
  endsWith: textTest("endsWith"),
};
export function prepare(query: Row, oracle: Oracle, depth = 0): Test[] {
  // Keep recursion bounded in the native evaluator. Delegate unusually deep
  // branches to the original predicate, preserving short-circuit evaluation.
  if (depth === 48)
    return [
      { kind: "delegate", key: "", check: (r) => oracle(r as Row, query) },
    ];
  const result: Test[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (key === "or") {
      const children = (Array.isArray(value) ? value : [])
        .filter(object)
        .map((q) => ({
          kind: "and",
          key: "",
          children: prepare(q, oracle, depth + 1),
        }));
      result.push({ kind: "or", key, children });
    } else if (!object(value)) {
      result.push({ kind: "never", key });
    } else {
      const children = Object.keys(ops)
        .filter((op) => op in value)
        .map((kind) => ({
          kind,
          key,
          operand: value[kind],
          check: ops[kind](value[kind]),
        }));
      if (children.length) result.push({ kind: "field", key, children });
      else
        result.push({
          kind: "nested",
          key,
          children: prepare(value, oracle, depth + 1),
        });
    }
  }
  return result;
}
export function compile(plan: Test[]): (row: Row) => boolean {
  const tests = plan.map(({ key, kind, children, check }) => {
    if (kind === "delegate") return check!;
    if (kind === "never") return () => false;
    if (kind === "or") {
      const alternatives = children!.map((c) => compile(c.children!));
      return (r: Row) => alternatives.some((f) => f(r));
    }
    if (kind === "nested") {
      const nested = compile(children!);
      return (r: Row) => {
        const x = r[key];
        return !object(x) || nested(x);
      };
    }
    const checks = children!.map((t) => t.check!);
    return (r: Row) => {
      const x = r[key];
      if (x === undefined) return false;
      for (const check of checks) if (!check(x)) return false;
      return true;
    };
  });
  return (r) => {
    for (const test of tests) if (!test(r)) return false;
    return true;
  };
}
