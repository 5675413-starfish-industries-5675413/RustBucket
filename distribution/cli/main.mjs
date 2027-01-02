import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
const root = resolve(import.meta.dirname, "../..");
const manifest = JSON.parse(
  readFileSync(
    join(
      root,
      existsSync(join(root, "distribution/package.json"))
        ? "distribution/package.json"
        : "package.json",
    ),
  ),
);
const groups = {
  command: "record CONFIG OUT | check CONFIG BASELINE OUT | audit RUN",
  http: "record CONFIG OUT | check CONFIG BASELINE OUT | audit RUN",
  assess:
    "discover PROJECT OUT | assess CONFIG OUT | handoff ASSESSMENT DECISIONS OUT | verify HANDOFF STAGE OUT | status HANDOFF ORIGINAL REPLACEMENT BASELINE CANDIDATE OUT | audit RUN [HANDOFF]",
  adopt: "COMPONENT HTTP_STATUS STATE_DIR",
  qualify: "OUT   (run the JSON Server integration)",
  bind: "describe CONTRACT | generate|check CONTRACT RUST OUT | pack CONTRACT RUST DIR OUT | verify DIR PIN",
  decide: "run PLAN OUT | audit RUN PIN",
  opportunities:
    "scan PROJECT OUT | calibrate OUT | profile CONFIG OUT [CALIBRATION] | audit RUN PIN | bench PROFILE PIN ID PROJECT OUT | link PROFILE PIN ID EVIDENCE DECISION_PIN",
  migrate: "run RECIPE DISPOSABLE_APP OUT | audit EVIDENCE PIN",
  implement:
    "inspect APP FILE | batch|generate APP FILE OUT EXPORT... | build APP DIR PIN MODULE | apply APP DIR PIN VERIFIED | rollback APP DIR PIN | qualify ADAPTER WORKSPACE OUT | qualify-controlled ADAPTER WORKSPACE OUT TARGET --dedicated | check-environment | audit-qualification FILE PIN | calibrate APP DIR PIN VERIFIED OUT | audit-profile FILE PIN | plan-route DIR PIN VERIFIED PROFILE PIN [TRACE PIN] | capture-start DIR FILE PIN --opt-in-{rehearsal,production} | capture-run DIR PIN JOB -- COMMAND... | capture-stop DIR PIN | economics FILE PIN CAPTURE PIN COSTS PIN | audit-economics REPORT PIN FILE PIN CAPTURE PIN COSTS PIN",
};
const builtins = {
  doctor:
    "[--native]   Check runtime and installation, optionally Rust and Cargo",
  sequence:
    "SCOPES PIN OUT | audit PLAN PIN | rehearse PLAN PIN BUNDLE PIN OUT --run-probe",
  scope:
    "PROJECT OUT | audit OUT PIN   Partition and assess a large repository",
  init: "PROJECT OUT   Discover a project and draft its assessment without running it",
  plan: "ONBOARDING_DIR PIN OUT   Check the draft and assess current sources",
  report:
    "EVIDENCE PIN [--costs CAPTURE PIN COSTS PIN] [--json]   Replay a qualification",
};
function usage(name) {
  if (name) {
    if (!Object.hasOwn(groups, name) && !Object.hasOwn(builtins, name))
      throw Error("Unknown command. Run rustbucket --help.");
    return (
      "rustbucket " +
      name +
      " " +
      (Object.hasOwn(groups, name) ? groups[name] : builtins[name])
    );
  }
  return [
    "RustBucket " + manifest.version,
    "",
    "Start here",
    ...Object.keys(builtins).map((k) => "  " + usage(k)),
    "",
    "Command groups",
    "  " + Object.keys(groups).join("  "),
    "",
    "Run rustbucket help GROUP for arguments. OUT must be a new directory.",
    "Use trusted projects for commands that build, execute or patch code.",
  ].join("\n");
}
async function doctor(native) {
  const req = createRequire(import.meta.url);
  const checks = [];
  const check = (name, actual, needed, ok = needed === actual) =>
    checks.push({ name, actual, needed, ok });
  check("node", process.versions.node, manifest.engines.node);
  const platform = process.platform + "-" + process.arch;
  check(
    "platform",
    platform,
    "darwin-arm64 or linux-x64",
    ["darwin-arm64", "linux-x64"].includes(platform),
  );
  for (const [name, version] of Object.entries(manifest.dependencies)) {
    let v = null;
    try {
      v = req(name + "/package.json").version;
    } catch {}
    check(name, v, version);
  }
  const missing = Object.entries(manifest.bin)
    .filter(([, rel]) => !existsSync(join(root, rel)))
    .map(([key]) => key);
  check(
    "entrypoints",
    Object.keys(manifest.bin).length - missing.length,
    Object.keys(manifest.bin).length,
  );
  if (native)
    for (const tool of ["rustc", "cargo"]) {
      const r = spawnSync(tool, ["--version"], {
        encoding: "utf8",
        cwd: root,
        timeout: 5000,
        env: { ...process.env, RUSTUP_AUTO_INSTALL: "0" },
      });
      check(tool, r.status === 0 ? r.stdout.split(" ")[1] : null, "1.100.0");
    }
  const ok = checks.every((c) => c.ok);
  if (!ok) process.exitCode = 1;
  return {
    schema: "rustbucket/doctor-v1",
    version: manifest.version,
    ok,
    checks,
    missing,
  };
}
async function main() {
  const [name, ...args] = process.argv.slice(2);
  if (!name || name === "--help" || name === "-h") return usage();
  if (name === "help" && args.length <= 1) return usage(args[0]);
  if (["--version", "-v"].includes(name) && !args.length)
    return manifest.version;
  if (args.length === 1 && ["-h", "--help"].includes(args[0]))
    return usage(name);
  if (Object.hasOwn(groups, name)) {
    const file = join(root, manifest.bin["rustbucket-" + name]);
    // Run the same module with the original streams and signal handlers.
    process.argv = [process.execPath, file, ...args];
    await import(pathToFileURL(file));
    return;
  }
  if (
    name === "doctor" &&
    (!args.length || (args.length === 1 && args[0] === "--native"))
  )
    return doctor(args.length === 1);
  if (name === "sequence") {
    const { sequence, audit } = await import("./sequence.mjs");
    if (
      args[0] === "rehearse" &&
      args.length === 7 &&
      args[6] === "--run-probe"
    )
      return (await import("./rehearse.mjs")).rehearse(...args.slice(1, 6));
    if (args.length === 3)
      return args[0] === "audit" ? audit(args[1], args[2]) : sequence(...args);
    throw Error(usage(name));
  }
  if (name === "scope") {
    const { scope, auditScope } = await import("./repository.mjs");
    if (args.length === 3 && args[0] === "audit")
      return auditScope(args[1], args[2]);
    if (args.length === 2) return scope(...args);
    throw Error(usage(name));
  }
  if (name === "init" && args.length === 2)
    return (await import("./onboard.mjs")).initialize(...args);
  if (name === "plan" && args.length === 3)
    return (await import("./onboard.mjs")).plan(...args);
  if (name === "report") return (await import("./report.mjs")).render(args);
  throw Error(usage(name));
}
try {
  const value = await main();
  if (value !== undefined)
    console.log(typeof value === "string" ? value : JSON.stringify(value));
} catch (err) {
  if (
    process.argv[2] !== "scope" &&
    /Inventory exceeds assessment limits|Discovery limit exceeded|AST node limit|Choose a component below/.test(
      err.message,
    )
  )
    console.error(
      "Try rustbucket scope PROJECT OUT for automatic partitioning.",
    );
  console.error(
    "rustbucket: " +
      String(err.message)
        .replace(/[\x00-\x1f\x7f]/g, " ")
        .slice(0, 600),
  );
  process.exitCode = 1;
}
