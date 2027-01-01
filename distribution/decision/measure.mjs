// Executed in a fresh process for each strategy and block. No adapter runs in audit.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hash, outputHash, rule, sequence, dispatch } from "./protocol.mjs";
import { host } from "./system.mjs";

const { manifest, block, arm } = JSON.parse(readFileSync(0));
const { plan, fixtures } = manifest;
const load = (p) => import(pathToFileURL(resolve(p)));
const adapter = await load(plan.adapter);
const rust = arm.startsWith("rust-");
const width = Number(arm.split("-")[1]);
let tsCalls = 0;
const bridge = width
  ? (await load(plan.binding + "/index.mjs")).createBinding((input) => {
      tsCalls++;
      return adapter.original(input);
    })
  : null;
const state = () => bridge?.status() ?? { owner: "typescript", checked: 0 };
if (rust) {
  const status = bridge.enable(structuredClone(fixtures.activation));
  assert.equal(status.reason, "verified", "native activation failed");
  assert.equal(status.checked, fixtures.activation.length);
}
const initial = state();
let calls = 0;
tsCalls = 0;
const identity = (x) => x;
const { prepare = identity, finish = identity } = adapter;
const stages = { prepare: prepare !== identity, finish: finish !== identity };
function component(input) {
  if (!bridge)
    return (arm === "optimized" ? adapter.optimized : adapter.original)(input);
  const parts = adapter.split(input, width);
  assert.ok(Array.isArray(parts));
  const results = [];
  for (const part of parts) {
    results.push(bridge.call(part));
    calls++;
  }
  return adapter.merge(results);
}
const now = process.hrtime.bigint;
const elapsed = (t) => Number(now() - t) / 1e6;
const order = sequence(fixtures.workloads, block);
function run(w, probe = false, capture = false) {
  const repeats = w.repeats;
  const batch = Array.from({ length: repeats }, () => structuredClone(w.input));
  const outputs = new Array(repeats);
  const phases = {
    prepare: stages.prepare ? 0 : null,
    component: 0,
    finish: stages.finish ? 0 : null,
  };
  const before = calls,
    originalBefore = tsCalls;
  const cpu = process.cpuUsage();
  const start = now();
  if (probe) {
    for (let i = 0; i < repeats; i++) {
      let data = batch[i];
      if (stages.prepare) {
        const start = now();
        data = prepare(data);
        phases.prepare += elapsed(start);
      }
      const mark = now();
      const result = component(data);
      phases.component += elapsed(mark);
      if (stages.finish) {
        const start = now();
        outputs[i] = finish(result);
        phases.finish += elapsed(start);
      } else outputs[i] = result;
    }
  } else {
    for (let i = 0; i < repeats; i++)
      outputs[i] = finish(component(prepare(batch[i])));
  }
  const ms = elapsed(start);
  const { user, system } = process.cpuUsage(cpu);
  const rssMiB = process.memoryUsage.rss() / 1048576;
  assert.equal(calls - before, dispatch(arm, w) * repeats, "wrong chunk count");
  assert.equal(state().owner, initial.owner, "fallback");
  assert.equal(
    tsCalls - originalBefore,
    rust ? 0 : calls - before,
    "unexpected TypeScript dispatch",
  );
  for (let i = 0; i < repeats; i++) {
    assert.deepEqual(outputs[i], w.expected, "ordered result mismatch");
    assert.deepEqual(batch[i], w.input, "input was mutated");
  }
  if (capture) return outputHash(outputs[0]);
  return probe ? phases : { ms, cpuMs: (user + system) / 1000, rssMiB };
}
const observations = order.map((w) => {
  const before = calls,
    originalBefore = tsCalls;
  const output = run(w, false, true);
  for (let i = 1; i < rule.warmups; i++) run(w);
  const samples = Array.from({ length: rule.samples }, () => run(w));
  const probes = Array.from({ length: rule.probes }, () => run(w, true));
  return {
    id: w.id,
    samples,
    probes,
    output,
    callsPerJob: dispatch(arm, w),
    nativeCalls: calls - before - (tsCalls - originalBefore),
  };
});
if (bridge) assert.equal(bridge.disable().reason, "disabled");
const final = state().owner;
assert.equal(final, "typescript");
for (const [i, w] of order.entries()) {
  const input = structuredClone(w.input);
  const prepared = prepare(input);
  const before = calls,
    originalBefore = tsCalls;
  // Exercise the disabled bridge itself for each previously native workload.
  const output = finish(
    bridge ? component(prepared) : adapter.original(prepared),
  );
  assert.equal(state().owner, "typescript");
  assert.deepEqual(output, w.expected, "rollback result");
  assert.deepEqual(input, w.input);
  observations[i].rollback = outputHash(output);
  observations[i].rollbackNativeCalls =
    calls - before - (tsCalls - originalBefore);
  assert.equal(tsCalls - originalBefore, dispatch(arm, w), "rollback dispatch");
}
writeFileSync(
  3,
  JSON.stringify({
    manifest: hash(manifest),
    block,
    arm,
    host: host(),
    stages,
    owner: initial.owner,
    verified: initial.checked,
    final,
    disabled: initial.owner === "rust" && state().reason === "disabled",
    observations,
  }),
);
