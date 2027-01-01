import { cpus, release, totalmem } from "node:os";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
export function host() {
  const cores = cpus();
  return {
    node: process.version,
    arch: process.arch,
    os: process.platform,
    release: release(),
    cpu: cores[0].model,
    cores: cores.length,
    memory: totalmem(),
    ci: Boolean(process.env.CI),
  };
}
export function power() {
  if (process.platform === "darwin") {
    const status = execFileSync("/usr/bin/pmset", ["-g", "batt"], {
      encoding: "utf8",
      timeout: 3000,
    });
    const source = status.match(/'(AC|Battery) Power'/)?.[1];
    if (!source) throw Error("Unknown Mac power state");
    return source;
  }
  const dir = "/sys/class/power_supply";
  if (process.platform === "linux") {
    try {
      const states = readdirSync(dir)
        .filter((s) => /^[A-Za-z0-9_-]+$/.test(s))
        .flatMap((s) => {
          try {
            return [readFileSync(dir + "/" + s + "/online", "utf8").trim()];
          } catch {
            return [];
          }
        });
      if (states.length) return states.includes("1") ? "AC" : "Battery";
    } catch {
      /* No power telemetry on some hosts. */
    }
  }
  return "unknown";
}
