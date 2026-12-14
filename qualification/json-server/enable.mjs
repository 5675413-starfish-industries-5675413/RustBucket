// Only the two exact module URLs in the pinned project may be replaced.
import { registerHooks } from "node:module";
import { count } from "./matcher.mjs";
if (process.env.NODE_TEST_CONTEXT)
  process.on("exit", () => {
    if (count()) console.log("G5 native calls " + count());
  });
const targets = new Set(
  ["../src/matches-where.ts", "../lib/matches-where.js"].map(
    (p) => new URL(p, import.meta.url).href,
  ),
);
const url = new URL("./matcher.mjs", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (targets.has(resolved.url)) return { url, shortCircuit: true };
    return resolved;
  },
});
