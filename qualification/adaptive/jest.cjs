const { createRequire } = process.getBuiltinModule("node:module");
for (const [name, hook] of createRequire(__filename)("./host.cjs")) {
  if (typeof hook !== "function") throw Error("missing host route");
  Object.defineProperty(globalThis, Symbol.for(name), { value: hook });
}
