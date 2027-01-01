import { createRequire } from "node:module";
import { isDeepStrictEqual, types } from "node:util";
import { read, resolveArtifact } from "./integrity.mjs";
const contract = read("./schema.json");
const require = createRequire(import.meta.url);
function invalid(path) {
  throw new TypeError("Outside binding contract at " + path);
}
// Accept only value trees. Check own descriptors before reading field values.
function validate(type, value) {
  const seen = new WeakSet();
  let nodes = 65537,
    bytes = 1048576;
  function visit(shape, x, path) {
    if (--nodes < 0) invalid(path);
    if (shape.nullable && x === null) return;
    if (shape.kind === "number") {
      if (!Number.isFinite(x)) invalid(path);
      return;
    }
    if (shape.kind === "boolean") {
      if (typeof x !== "boolean") invalid(path);
      return;
    }
    if (shape.kind === "string") {
      if (
        typeof x !== "string" ||
        !x.isWellFormed() ||
        (bytes -= Buffer.byteLength(x)) < 0
      )
        invalid(path);
      return;
    }
    if (!x || typeof x !== "object" || types.isProxy(x) || seen.has(x))
      invalid(path);
    seen.add(x);
    function field(key, child) {
      const desc = Object.getOwnPropertyDescriptor(x, key);
      if (!desc?.enumerable || !Object.hasOwn(desc, "value"))
        invalid(path + "." + key);
      visit(child, desc.value, path + "." + key);
    }
    if (shape.kind === "array") {
      if (
        !Array.isArray(x) ||
        Object.getPrototypeOf(x) !== Array.prototype ||
        x.length > nodes ||
        Reflect.ownKeys(x).length !== x.length + 1
      )
        invalid(path);
      for (let i = 0; i < x.length; i++) field(i, shape.item);
    } else {
      if (Object.getPrototypeOf(x) !== Object.prototype) invalid(path);
      let count = 0;
      for (const f of contract.records[shape.kind]) {
        if (f.optional && !Object.hasOwn(x, f.name)) {
          if (f.name in x) invalid(path + "." + f.name);
          continue;
        }
        field(f.name, f.shape);
        count++;
      }
      if (count !== Reflect.ownKeys(x).length) invalid(path);
    }
  }
  visit({ kind: type }, value, type);
  return value;
}

function load() {
  const { identity, file } = resolveArtifact();
  const addon = require(file);
  if (addon.identity !== identity || typeof addon.invoke !== "function")
    throw new Error("Wrong native binding");
  return addon.invoke;
}
export function createBinding(original) {
  if (typeof original !== "function")
    throw new TypeError("Original function required");
  let native = null,
    reason = "default",
    checked = 0;
  const status = () => ({
    owner: native ? "rust" : "typescript",
    reason,
    checked,
  });
  const disable = () => {
    native = null;
    checked = 0;
    reason = "disabled";
    return status();
  };
  function enable(cases) {
    disable();
    reason = "artifact-unavailable";
    try {
      const candidate = load();
      reason = "verification-failed";
      if (!Array.isArray(cases) || !cases.length || cases.length > 10000)
        return status();
      for (let i = 0; i < cases.length; i++) {
        const { input, expected } = cases[i];
        validate(contract.input, input);
        validate(contract.output, expected);
        for (const fn of [original, candidate]) {
          const result = validate(contract.output, fn(structuredClone(input)));
          if (!isDeepStrictEqual(result, expected)) return status();
        }
      }
      native = candidate;
      reason = "verified";
      checked = cases.length;
    } catch {
      // Only caller-provided qualification fixtures ran. No live request ran.
    }
    return status();
  }
  function call(input) {
    validate(contract.input, input);
    if (!native) return validate(contract.output, original(input));
    try {
      return validate(contract.output, native(input));
    } catch (error) {
      disable();
      reason = "native-failed";
      throw error; // Never replay an invocation with an uncertain outcome.
    }
  }
  return Object.freeze({ call, enable, disable, status });
}
