import { editDistance } from "./string.js";
export function scoreOptions({ query, values }) {
  return { scores: values.map((name) => editDistance(query, name)) };
}
