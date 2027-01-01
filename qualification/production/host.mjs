import { execFileSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { preflight } from "../../distribution/implement/controls.mjs";

export function quotas(path, read) {
  const base = "/sys/fs/cgroup";
  let dir = resolve(base, "." + path);
  const values = [];
  while (dir.startsWith(base + "/")) {
    values.push(read(join(dir, "cpu.max")).trim());
    dir = dirname(dir);
  }
  if (dir !== base) throw Error("invalid cgroup");
  return values;
}
export function inspectHost() {
  const state = preflight();
  const { issues } = state;
  const tools = {};
  for (const [cmd, pattern] of [
    ["node", /^v26\.13\.1$/],
    ["npm", /^11\.20\.0$/],
    ["rustc", /^rustc 1\.100\.0 /],
    ["cargo", /^cargo 1\.100\.0 /],
    ["python3", /^Python 3\.1[1-9]\./],
    ["cc", /\S/],
    ["make", /\S/],
    ["tar", /\S/],
  ]) {
    try {
      const v = execFileSync(cmd, ["--version"], {
        timeout: 10000,
        encoding: "utf8",
        stdio: "pipe",
      })
        .split("\n")[0]
        .trim();
      tools[cmd] = v;
      if (!pattern.test(v)) issues.push("version-" + cmd);
    } catch {
      issues.push("missing-" + cmd);
    }
  }
  if (process.getuid() === 0) issues.push("use-unprivileged-account");
  if (
    [
      "NODE_OPTIONS",
      "NODE_PATH",
      "NODE_V8_COVERAGE",
      "NODE_COMPILE_CACHE",
      "RUSTFLAGS",
      "CARGO_ENCODED_RUSTFLAGS",
      "RUSTC_WRAPPER",
    ].some((k) => process.env[k])
  )
    issues.push("build-or-runtime-overrides");
  if (process.platform === "linux") {
    if (existsSync("/.dockerenv") || existsSync("/run/.containerenv"))
      issues.push("container");
    try {
      const read = (p) => readFileSync(p, "utf8");
      const path = read("/proc/self/cgroup")
        .split("\n")
        .find((s) => s.startsWith("0::/"))
        .slice(3);
      state.cpuMax = quotas(path, read);
      if (!state.cpuMax.every((v) => /^max [1-9]\d*$/.test(v)))
        issues.push("cpu-quota");
    } catch {
      issues.push("cpu-quota-unverified");
    }
  }
  return { ...state, tools };
}
if (import.meta.main) {
  const state = inspectHost();
  console.log(JSON.stringify(state, null, 2));
  if (state.issues.length) process.exitCode = 1;
}
