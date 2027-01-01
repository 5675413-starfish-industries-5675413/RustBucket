import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { types } from "node:util";
import { join } from "node:path";
import { readFileSync, appendFileSync, lstatSync } from "node:fs";
import { createHash } from "node:crypto";
const root = import.meta.dirname;
const require = createRequire(import.meta.url);
function trusted(file, pin) {
  const bytes = readFileSync(join(root, file));
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    pin,
    "digest mismatch " + file,
  );
  return bytes;
}
const pin = process.env.RB_CANDIDATE_PIN;
const { models, files } = JSON.parse(trusted("candidate.json", pin));
trusted("route.mjs", files["route.mjs"]);
trusted("kernels.mjs", files["kernels.mjs"]);
const { reference } = require("./kernels.mjs");
const checks = JSON.parse(
  trusted("verified.json", process.env.RB_VERIFIED_PIN),
);
assert.equal(checks.candidate, pin);
const mode = process.env.RB_BATCH_MODE ?? "auto";
assert.ok(
  [
    "auto",
    "js",
    "eager",
    "scalar",
    "adaptive",
    "lazy",
    "observe",
    "workload",
  ].includes(mode),
);
let rules, permits, windowFor, selected;
const observe = mode === "observe",
  planned = observe || mode === "workload";
if (mode === "adaptive" || planned) {
  trusted("profile.mjs", files["profile.mjs"]);
  ({ permits, windowFor } = require("./profile.mjs"));
  const { activate, digest } = require("./profile.mjs");
  const stat = lstatSync(process.env.RB_PROFILE_FILE);
  assert.ok(stat.isFile() && stat.size <= 2097152);
  const data = readFileSync(process.env.RB_PROFILE_FILE);
  assert.ok(data.length <= 2097152);
  assert.equal(
    digest(data),
    process.env.RB_PROFILE_PIN,
    "profile digest mismatch",
  );
  rules = activate(JSON.parse(data), pin, process.env.RB_VERIFIED_PIN, models);
  if (planned) {
    const names = JSON.parse(process.env.RB_WORKLOAD_EXPORTS);
    assert.ok(
      Array.isArray(names) &&
        names.length > 0 &&
        new Set(names).size === names.length &&
        names.every((n) => rules.has(n) && rules.get(n).threshold !== null),
      "invalid workload selection",
    );
    selected = new Set(names);
  }
}
function permitted(owner, size) {
  return !rules || permits(rules.get(owner.model.name), size);
}
const owners = [];
export const stats = Object.create(null);
export function disable() {
  for (const owner of owners) {
    if (globalThis[owner.key] === owner.hook) delete globalThis[owner.key];
    owner.bridge?.disable();
    owner.state.disabled = true;
  }
}
function load(owner) {
  const { model: m, state } = owner;
  const base = m.name + "/binding/",
    check = checks.results[m.name];
  const manifest = JSON.parse(trusted(base + "manifest.json", check.manifest));
  for (const [f, d] of Object.entries(manifest.files)) trusted(base + f, d);
  trusted(base + "native.node", check.binary);
  trusted(base + "build.json", check.build);
  const activation = m.name + "/activation.json";
  const inputs = JSON.parse(trusted(activation, files[activation]));
  const bridge = require(join(root, base, "index.mjs")).createBinding((input) =>
    reference(m, input),
  );
  const status = bridge.enable(
    inputs.map(({ input }) => ({ input, expected: reference(m, input) })),
  );
  assert.equal(status.owner, "rust", "activation failed");
  state.loads++;
  owner.bridge = bridge;
}
function dispatch(owner, input, work) {
  const { state, model: m } = owner;
  if (state.disabled) throw Error("disabled dispatch");
  state.work = Math.min(Number.MAX_SAFE_INTEGER, state.work + work);
  let accepted = true;
  if (m.kind === "distance")
    accepted = planned
      ? owner.window.score(input.query.length, input.values.length, work)
      : permitted(owner, work);
  if (observe && accepted)
    state.projected = Math.min(Number.MAX_SAFE_INTEGER, state.projected + work);
  if (
    state.unavailable ||
    mode === "js" ||
    observe ||
    !accepted ||
    (!owner.bridge && mode === "auto" && state.work < m.threshold)
  ) {
    state.js += input.values?.length ?? 1;
    return reference(m, input);
  }
  if (!owner.bridge) {
    try {
      load(owner);
    } catch (err) {
      // No live invocation has occurred. Let the original or JS control finish.
      state.unavailable = true;
      state.js += input.values?.length ?? 1;
      return reference(m, input);
    }
  }
  try {
    const result = owner.bridge.call(input);
    if (input.values && !m.reduce)
      assert.equal(result.values.length, input.values.length);
    state.calls++;
    state.native += input.values?.length ?? 1;
    return result;
  } catch (error) {
    disable();
    throw error;
  }
}
function eligible(text) {
  return (
    typeof text === "string" &&
    text.length <= 256 &&
    /^[\x00-\x7f]*$/.test(text)
  );
}
// Materialize only a bounded prefix. Yield once per source item, in order.
function* pairs(owner, items, query) {
  const { state, width } = owner;
  if (!eligible(query)) {
    state.fallback++;
    owner.window?.reset();
    yield* items;
    return;
  }
  let batch = [],
    work = 0;
  function* flush() {
    const scores = dispatch(owner, { query, values: batch }, work).values;
    for (let i = 0; i < batch.length; i++) yield [batch[i], scores[i]];
    batch = [];
    work = 0;
  }
  for (const value of items) {
    if (!eligible(value) || state.disabled) {
      if (batch.length) yield* flush();
      state.fallback++;
      owner.window?.reset();
      yield value;
    } else {
      batch.push(value);
      work += query.length * value.length;
      if (batch.length === width) yield* flush();
    }
  }
  if (batch.length) yield* flush();
}
function numbers(owner, values) {
  const { state, model, width } = owner;
  const fallback = () => {
    state.fallback++;
    return undefined;
  };
  if (
    types.isProxy(values) ||
    !Array.isArray(values) ||
    values.length > 65536 ||
    Object.getPrototypeOf(values) !== Array.prototype ||
    Reflect.ownKeys(values).length !== values.length + 1
  )
    return fallback();
  for (let i = 0; i < values.length; i++) {
    const d = Object.getOwnPropertyDescriptor(values, i);
    if (
      !d ||
      !Object.hasOwn(d, "value") ||
      !Number.isFinite(d.value) ||
      Math.abs(d.value) > 1e6
    )
      return fallback();
  }
  if (
    !permitted(owner, values.length) ||
    (mode === "auto" && values.length < model.threshold)
  ) {
    state.small++;
    return undefined;
  }
  if (observe) return recordOriginal(state, values.length);
  const output = [];
  let seed = 0;
  for (let i = 0; i < values.length; i += width) {
    const part = values.slice(i, i + width);
    const result = dispatch(
      owner,
      { values: part, ...(model.reduce ? { seed } : {}) },
      part.length,
    );
    if (model.reduce) seed = result.total;
    else output.push(...result.values);
  }
  return model.reduce ? seed : output;
}
function text(owner, value) {
  const { state } = owner;
  if (
    typeof value !== "string" ||
    value.length > 1048576 ||
    !value.isWellFormed() ||
    Buffer.byteLength(value) > 1048576
  ) {
    state.fallback++;
    return undefined;
  }
  if (mode === "auto" || mode === "js" || !permitted(owner, value.length)) {
    state.small++;
    return undefined;
  }
  if (observe) return recordOriginal(state, value.length);
  return dispatch(owner, { text: value }, value.length).value;
}
function recordOriginal(state, size) {
  state.work = Math.min(Number.MAX_SAFE_INTEGER, state.work + size);
  state.projected = state.work;
  return undefined;
}
for (const model of models) {
  const key = Symbol.for(model.key);

  const state = (stats[model.name] = {
    mode,
    calls: 0,
    loads: 0,
    native: 0,
    js: 0,
    fallback: 0,
    small: 0,
    work: 0,
    unavailable: false,
    disabled: false,
  });
  if (planned) {
    state.profile = process.env.RB_PROFILE_PIN;
    state.projected = 0;
    if (!selected.has(model.name)) continue;
  }
  assert.ok(!(key in globalThis), "occupied route");
  const owner = {
    window:
      planned && model.kind === "distance"
        ? windowFor(rules.get(model.name))
        : undefined,
    key,
    model,
    state,
    width: mode === "scalar" ? 1 : model.width,
  };
  owner.hook =
    model.kind === "distance"
      ? (items, query) => pairs(owner, items, query)
      : model.kind === "numeric"
        ? (items) => numbers(owner, items)
        : (value) => text(owner, value);
  owners.push(owner);
  if (mode === "eager" || mode === "scalar") load(owner);
}
for (const { key, hook } of owners)
  Object.defineProperty(globalThis, key, { value: hook, configurable: true });
if (process.env.RB_GENERATED_TRACE)
  process.on("exit", () =>
    appendFileSync(
      process.env.RB_GENERATED_TRACE,
      JSON.stringify(stats) + "\n",
    ),
  );
