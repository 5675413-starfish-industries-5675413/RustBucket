import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { count, nativeCalls } from "./matcher.mjs";
import { variant } from "./variant.mjs";

const url = (p) => new URL(p, import.meta.url).href;
const targets = new Map([
  [
    url("../src/service.ts"),
    "results.filter((item) => matchesWhere(item as JsonObject, opts.where))",
  ],
  [
    url("../lib/service.js"),
    "results.filter((item) => matchesWhere(item, opts.where))",
  ],
]);
registerHooks({
  load(id, context, next) {
    const literal = targets.get(id);
    if (!literal) return next(id, context);
    const source = readFileSync(new URL(id), "utf8");
    assert.equal(
      source.split(literal).length,
      2,
      "Unexpected service filter site",
    );
    const prefix =
      'import {select as selectRows} from "../bridge/matcher.mjs";\n';
    return {
      shortCircuit: true,
      format: id.endsWith(".ts") ? "module-typescript" : "module",
      source:
        prefix + source.replace(literal, "selectRows(results, opts.where)"),
    };
  },
});
process.on("exit", () => {
  if (process.env.NODE_TEST_CONTEXT && count())
    console.log("G6 scans", count(), "batches", nativeCalls());
  if (process.argv[1]?.endsWith("/bridge/server.mjs")) {
    assert.ok(count() > 0);
    if (variant === "batch") assert.ok(nativeCalls() > 0);
  }
});
