// Same ASCII domain and one-row recurrence as the port.
export function optimized({ query, values }) {
  const upper = query.toUpperCase();
  const row = new Uint16Array(query.length + 1);
  const scores = [];
  for (const name of values) {
    const folded = name.toUpperCase();
    for (let j = 0; j <= query.length; j++) row[j] = j;
    for (let i = 0; i < name.length; i++) {
      let diagonal = row[0];
      row[0] = i + 1;
      for (let j = 0; j < query.length; j++) {
        const cost = name[i] === query[j] ? 0 : folded[i] === upper[j] ? 1 : 3;
        const above = row[j + 1];
        row[j + 1] = Math.min(1 + Math.min(above, row[j]), diagonal + cost);
        diagonal = above;
      }
    }
    scores.push(row[query.length]);
  }
  return { scores };
}
export function split({ query, values }, width) {
  const parts = [];
  for (let i = 0; i < values.length; i += width)
    parts.push({ query, values: values.slice(i, i + width) });
  return parts;
}
export function merge(parts) {
  return { scores: parts.flatMap((p) => p.scores) };
}
