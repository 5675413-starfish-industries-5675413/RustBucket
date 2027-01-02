// One fresh process per observation. Do not mix probe output with route evidence.
import { writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { digest } from "../implement/profile.mjs";
import assert from "node:assert/strict";

const stats = [];
const routes = JSON.parse(readFileSync(0, "utf8"));
for (const { root, candidate, verified, route } of routes) {
  const file = join(root, "route.mjs");
  assert.equal(digest(readFileSync(file)), route, "route drift");
  process.env.RB_CANDIDATE_PIN = candidate;
  process.env.RB_VERIFIED_PIN = verified;
  process.env.RB_BATCH_MODE = "eager";
  stats.push((await import(pathToFileURL(file))).stats);
}
for (const key of ["RB_CANDIDATE_PIN", "RB_VERIFIED_PIN", "RB_BATCH_MODE"])
  delete process.env[key];
await import(pathToFileURL(process.argv[2]));
process.on("exit", () => writeFileSync(3, JSON.stringify(stats)));
