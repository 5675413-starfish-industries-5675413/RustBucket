import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { setImmediate as turn } from "node:timers/promises";
import {
  protocol,
  queries,
  dataset,
  digest,
  expected,
  expectedCalls,
  hash,
} from "./protocol.mjs";
const variant = process.argv[2];
const load = (p) => import(pathToFileURL(resolve(p)));
if (variant !== "original") await load("bridge/enable.mjs");
const { Service } = await load("lib/service.js");
const bridge = variant === "original" ? null : await load("bridge/matcher.mjs");
const posts = dataset();
const service = new Service({ data: { posts } });
const hashes = {},
  metrics = {};
for (const [name, where] of Object.entries(queries)) {
  const find = () => service.find("posts", { where });
  const verify = (rows) => {
    assert.equal(digest(rows), expected[name]);
    assert.ok(rows.every((r) => posts[Number(r.id)] === r));
  };
  const before = bridge?.nativeCalls?.() ?? 0;
  for (let i = 0; i < protocol.warmups; i++) verify(find());
  const m = (metrics[name] = { ms: [], turnMs: [], cpuUs: [], rssBytes: [] });
  for (let i = 0; i < protocol.samples; i++) {
    await turn();
    const tick = turn();
    const cpu = process.cpuUsage();
    const start = process.hrtime.bigint();
    const result = find();
    const end = process.hrtime.bigint();
    const { user, system } = process.cpuUsage(cpu);
    await tick;
    m.turnMs.push(Number(process.hrtime.bigint() - start) / 1e6);
    m.ms.push(Number(end - start) / 1e6);
    m.cpuUs.push(user + system);
    m.rssBytes.push(process.memoryUsage.rss());
    verify(result);
  }
  if (variant === "planned" || variant === "batch")
    m.batches = bridge.nativeCalls() - before;
  hashes[name] = expected[name];
}
const calls = bridge?.count() ?? 0;
assert.equal(calls, expectedCalls(variant));
const fixture = hash(JSON.stringify(posts));
console.log(JSON.stringify({ variant, fixture, hashes, metrics, calls }));
