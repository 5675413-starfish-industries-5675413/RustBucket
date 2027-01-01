import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  statSync,
  readdirSync,
  chmodSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { digest, host } from "../../distribution/implement/profile.mjs";
import {
  start,
  stop,
  run,
  pinned,
} from "../../distribution/implement/capture.mjs";
import {
  protocol,
  schedule,
  select,
  decide,
} from "../../distribution/implement/strategy.mjs";
import { economics, replay } from "../../distribution/implement/economics.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "capture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = join(root, "test.json"),
    dir = join(root, "window");
  const spec = {
    id: "example",
    modes: ["original", "off"],
    inputs: { train: "a".repeat(64), validate: "b".repeat(64) },
    setupNs: 100,
    horizon: 100,
  };
  const result = { persisted: digest("a") };
  const row = (slot) => ({
    slot,
    ns: 5000,
    trace: [],
    js: 0,
    native: 0,
    loads: 0,
    runtime: slot.mode,
    power: "unknown",
    result,
    output: digest(JSON.stringify(result)),
  });
  const train = schedule(spec.modes, "train").map(row),
    validate = schedule(spec.modes, "validate").map(row);
  const lock = select(spec, train);
  const tests = { passed: 1, failed: 0 };
  const data = JSON.stringify({
    schema: "rustbucket/workflow-v1",
    protocol,
    tests: { original: tests, patched: tests, restored: tests },
    restored: true,
    power: "unknown",
    machine: host(),
    jobs: [
      {
        spec,
        train,
        validate,
        lock,
        decision: decide(spec, train, validate, lock),
        rollback: row({ mode: "rollback" }),
        routes: {},
      },
    ],
  });
  writeFileSync(file, data);
  const receipt = digest(data);
  const open = () => start(dir, file, receipt, "--opt-in-rehearsal").pin;
  return { file, dir, receipt, open, root };
}
test("no side effects before explicit consent and verification", async (t) => {
  const { file, dir, receipt, open } = fixture(t);
  assert.throws(() => start(dir, file, receipt, "production"));
  assert.throws(() => start(dir, file, "0".repeat(64), "--opt-in-production"));
  assert.ok(!existsSync(dir));
  const pin = open();
  assert.throws(open);
  assert.equal(statSync(dir).mode & 0o777, 0o700);
  const marker = join(dir, "bad");
  const args = [
    "--",
    process.execPath,
    "-e",
    "require('fs').writeFileSync(process.argv[1],'bad')",
    marker,
  ];
  await assert.rejects(run(dir, pin, "wrong", ...args));
  await assert.rejects(run(dir, "bad", "example", ...args));
  chmodSync(dir, 0o755);
  await assert.rejects(run(dir, pin, "example", ...args));
  assert.ok(!existsSync(marker));
});
test("concurrent accounting refuses premature or duplicate close and retains no command data", async (t) => {
  const { dir, open } = fixture(t),
    pin = open();
  const secret = "private-value-52892";
  const pending = Array.from({ length: 4 }, () =>
    run(
      dir,
      pin,
      "example",
      "--",
      process.execPath,
      "-e",
      "setTimeout(()=>{},75)",
      secret,
    ),
  );
  assert.throws(() => stop(dir, pin), /unfinished/);
  assert.deepEqual(await Promise.all(pending), [0, 0, 0, 0]);
  assert.equal(
    await run(
      dir,
      pin,
      "example",
      "--",
      process.execPath,
      "-e",
      "process.exit(18)",
    ),
    18,
  );
  assert.equal(await run(dir, pin, "example", "--", join(dir, "absent")), 127);
  const final = stop(dir, pin);
  const x = pinned(join(dir, "capture.json"), final.pin);
  assert.equal(x.counts[0].ok, 4);
  assert.equal(x.counts[0].failed, 2);
  assert.throws(() => stop(dir, pin));
  await assert.rejects(run(dir, pin, "example", "--", process.execPath, "-v"));
  for (const f of readdirSync(dir)) {
    const path = join(dir, f);
    assert.equal(statSync(path).mode & 0o077, 0);
    const b = readFileSync(path);
    for (const s of [secret, process.execPath, dir, "setTimeout"])
      assert.ok(!b.includes(s));
  }
});
test("CLI preserves streams and child status without echoing arguments", (t) => {
  const { dir, open } = fixture(t),
    pin = open();
  const r = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../distribution/implement/cli.mjs"),
      "capture-run",
      dir,
      pin,
      "example",
      "--",
      process.execPath,
      "-e",
      "console.log('out');console.error('err');process.exitCode=12",
      "not-recorded",
    ],
    { encoding: "utf8" },
  );
  assert.equal(r.status, 12);
  assert.equal(r.stdout, "out\n");
  assert.equal(r.stderr, "err\n");
  assert.equal(
    pinned(join(dir, "capture.json"), stop(dir, pin).pin).counts[0].failed,
    1,
  );
});
test("pin every economics input and reject repinned decision drift", async (t) => {
  const { file, dir, receipt, open, root } = fixture(t),
    pin = open();
  await run(dir, pin, "example", "--", process.execPath, "-e", "0");
  const costs = join(
    import.meta.dirname,
    "../../examples/migration/economics/costs.json",
  );
  const args = [
    file,
    receipt,
    join(dir, "capture.json"),
    stop(dir, pin).pin,
    costs,
    digest(readFileSync(costs)),
  ];
  const result = economics(...args);
  assert.equal(result.jobs[0].selected, "original");
  for (const idx of [1, 3, 5])
    assert.throws(() => economics(...args.with(idx, "x")));
  const output = join(root, "report.json");
  const save = () => {
    const bytes = JSON.stringify(result);
    writeFileSync(output, bytes);
    return digest(bytes);
  };
  assert.ok(replay(output, save(), ...args).verified);
  result.jobs[0].selected = "fixed";
  assert.throws(
    () => replay(output, save(), ...args),
    /economic decision drift/,
  );
});
