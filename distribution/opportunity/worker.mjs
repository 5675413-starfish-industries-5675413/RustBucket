// Only this bounded child imports the user workload or the native calibration.
import { Session } from "node:inspector/promises";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { outputHash } from "../decision/protocol.mjs";
const { mode, entry, files, expected } = JSON.parse(readFileSync(0));
const url = (name) => pathToFileURL(resolve(name)).href;
const lookup = new Map(files.map((f) => [url(f), f]));
async function calibration() {
  const { createBinding } = await import(url(entry));
  const sizes = [0, 1, 64];
  const api = createBinding((x) => x);
  const inputs = sizes.map((n) => ({
    values: Array.from({ length: n }, (_, i) => i),
  }));
  assert.equal(
    api.enable(inputs.map((input) => ({ input, expected: input }))).owner,
    "rust",
  );
  const windows = [];
  for (let block = -1; block < 9; block++)
    for (const i of [0, 1, 2]) {
      const idx = (i + block + 3) % 3,
        input = inputs[idx],
        n = 512;
      const outputs = new Array(n);
      const start = process.hrtime.bigint();
      for (let j = 0; j < n; j++) outputs[j] = api.call(input);
      const ns = Number(process.hrtime.bigint() - start);
      for (const output of outputs) assert.deepEqual(output, input);
      assert.equal(api.status().owner, "rust");
      if (block >= 0) windows.push({ width: sizes[idx], n, ns });
    }
  assert.equal(api.disable().owner, "typescript");
  assert.deepEqual(api.call(inputs[1]), inputs[1]);
  return windows;
}
async function profile() {
  const { run } = await import(url(entry));
  assert.equal(typeof run, "function", "workload must export run()");
  const session = new Session();
  session.connect();
  const post = (method, args = {}) => session.post("Profiler." + method, args);
  await post("enable");
  const sampling = mode === "cpu";
  if (sampling) {
    await post("setSamplingInterval", { interval: 500 });
    await post("start");
  } else
    await post("startPreciseCoverage", { callCount: true, detailed: false });
  const cpu = process.cpuUsage(),
    start = process.hrtime.bigint();
  const observed = await run();
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  const usage = process.cpuUsage(cpu);
  const data = await post(sampling ? "stop" : "takePreciseCoverage");
  session.disconnect();
  assert.deepEqual(observed, expected, "workload output mismatch");
  const common = {
    mode,
    output: outputHash(observed),
    ms,
    cpuMs: (usage.user + usage.system) / 1000,
  };
  if (!sampling) {
    const ranges = [];
    for (const script of data.result) {
      const file = lookup.get(script.url);
      if (!file) continue;
      for (const f of script.functions) {
        const { startOffset: start, endOffset: end, count } = f.ranges[0];
        if (count > 0 && f.functionName)
          ranges.push({ file, name: f.functionName, start, end, count });
      }
    }
    return { ...common, ranges };
  }
  const { nodes, samples, timeDeltas } = data.profile;
  // Preserve the tree and sample stream without recording external filesystem paths.
  const frames = nodes.map(({ id, callFrame: f, children = [] }) => {
    const file = lookup.get(f.url) ?? null;
    const name = file
      ? f.functionName
      : ["(idle)", "(garbage collector)", "(root)"].includes(f.functionName)
        ? f.functionName
        : "(other)";
    return {
      id,
      file,
      name,
      line: f.lineNumber + 1,
      column: f.columnNumber + 1,
      children,
    };
  });
  return { ...common, frames, samples, timeDeltas };
}
const result = mode === "calibrate" ? await calibration() : await profile();
writeFileSync(3, JSON.stringify(result));
