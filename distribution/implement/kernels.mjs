// Independent JS control. The distance recurrence retains only one row.
function distances({ penalty, mismatch }, { query, values }) {
  const row = new Uint16Array(query.length + 1),
    upper = query.toUpperCase();
  return values.map((word) => {
    const folded = word.toUpperCase();
    for (let j = 0; j <= query.length; j++) row[j] = j;
    for (let i = 0; i < word.length; i++) {
      let diagonal = row[0];
      row[0] = i + 1;
      for (let j = 0; j < query.length; j++) {
        const above = row[j + 1],
          cost =
            word[i] === query[j]
              ? 0
              : folded[i] === upper[j]
                ? penalty
                : mismatch;
        row[j + 1] = Math.min(1 + Math.min(above, row[j]), diagonal + cost);
        diagonal = above;
      }
    }
    return row[query.length];
  });
}
function evaluate(node, x) {
  if (node === "x") return x;
  if (typeof node === "number") return node;
  const [op, a, b] = node,
    v = evaluate(a, x);
  if (op === "abs") return Math.abs(v);
  if (op === "neg") return -v;
  const w = evaluate(b, x);
  if (op === "+") return v + w;
  if (op === "-") return v - w;
  if (op === "*") return v * w;
  throw Error("unknown arithmetic");
}
export function reference(model, input) {
  if (model.kind === "dedent") {
    const lines = input.text.split(/\r?\n/);
    let start = 0,
      end = lines.length,
      indent = Infinity;
    while (start < end && !lines[start].trim()) start++;
    while (end > start && !lines[end - 1].trim()) end--;
    const middle = lines.slice(start, end);
    for (const line of middle)
      if (line.length) indent = Math.min(indent, line.search(/\S/));
    return { value: middle.map((line) => line.substring(indent)).join("\n") };
  }
  if (["trim", "trimStart", "trimEnd"].includes(model.kind))
    return { value: input.text[model.kind]() };
  if (model.kind === "text") return { value: input.text.replace(/\s+/gu, " ") };
  if (model.kind === "line") return { value: /\n/.test(input.text) };
  if (model.kind === "distance") return { values: distances(model, input) };
  const values = input.values.map((x) =>
    model.stages.reduce((v, op) => evaluate(op, v), x),
  );
  return model.reduce
    ? { total: values.reduce((a, b) => a + b, input.seed) }
    : { values };
}
