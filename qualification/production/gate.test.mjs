import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtempSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import {
  template,
  review,
  checkPricing,
  verifyDb,
  windowData,
  sensitivity,
  verifyStudy,
  checkInvocation,
} from "./gate.mjs";
import { quotas } from "./host.mjs";
import { digest } from "../../distribution/implement/profile.mjs";
import { day } from "../../distribution/implement/capture.mjs";
import { targetId } from "../../distribution/implement/controls.mjs";
import example from "../../examples/migration/economics/costs.json" with { type: "json" };

const study = digest("study"),
  target = digest("target");
const plan = {
  ...template("typedoc", study, target),
  earliestMs: day,
  latestMs: 10 * day,
  consent: digest("authority"),
  pricing: digest("pricing"),
  mapping: { includes: digest("include job"), repair: digest("repair job") },
};
const check = (p, when = day) => review(p, "typedoc", study, target, when);
test("approval binds project, study, target and complete workload mapping", () => {
  check(plan);
  for (const change of [
    { study: target },
    { target: study },
    { key: "sql" },
    { extra: true },
    { mapping: { includes: digest("a") } },
    { mapping: { ...plan.mapping, other: digest("b") } },
  ])
    assert.throws(() => check({ ...plan, ...change }));
});
test("unfilled consent, placeholder and repeated references fail closed", () => {
  for (const consent of [
    null,
    "0".repeat(64),
    plan.pricing,
    plan.mapping.includes,
    "not-a-digest",
  ])
    assert.throws(() => check({ ...plan, consent }));
});
test("require seven days left in a bounded approval", () => {
  check(plan, 3 * day);
  for (const t of [day - 1, 3 * day + 1, NaN])
    assert.throws(() => check(plan, t));
  assert.throws(() => check({ ...plan, latestMs: 91 * day + 1 }));
});
test("sample costs, unreviewable rates and premature attestations cannot open a window", () => {
  const policy = { ...example, days: 180 };
  checkPricing(policy);
  for (const change of [
    example,
    { volumeFloor: 0 },
    { days: 1.5 },
    { representative: true },
    { outputsReviewed: true },
    { computeUsdPerHour: NaN },
    { engineeringUsdPerHour: 5001 },
    { realizableFraction: 2 },
    { js: { ...policy.js, reviewHours: -5 } },
    { extra: 0 },
  ])
    assert.throws(() => checkPricing({ ...policy, ...change }));
});
test("cgroup checks include constrained ancestors without recording their names", () => {
  assert.deepEqual(
    quotas("/slice/service", (p) =>
      p.includes("service/") ? "max 100000" : "200000 100000",
    ),
    ["max 100000", "200000 100000"],
  );
  assert.throws(() => quotas("/../other", () => ""), /cgroup/);
  assert.deepEqual(
    quotas("/", () => assert.fail()),
    [],
  );
});
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "rb18-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const save = (f, x) => {
    const data = JSON.stringify(x);
    writeFileSync(join(dir, f), data, { mode: 0o600 });
    return digest(data);
  };
  const session = save("session.json", {
    schema: "rustbucket/session-v1",
    start: 5,
    jobs: ["mysql"],
    receipt: study,
    host: target,
    kind: "rehearsal",
  });
  const counts = [{ job: "mysql", ok: 1, failed: 0, totalMs: 10 }];
  const summary = {
    session,
    receipt: study,
    host: target,
    kind: "rehearsal",
    ended: 20,
    durationMs: 15,
    counts,
  };
  const capture = save("capture.json", summary);
  const path = join(dir, "counts.sqlite");
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec(
    "create table state(pin,closed); create table counts(job,pending,ok,failed,totalMs);insert into counts values('mysql',0,1,0,10)",
  );
  db.prepare("insert into state values(?,1)").run(session);
  db.close();
  return { dir, session, capture, summary, path, save };
}
test("closed private counters must agree with session, clock and kind", (t) => {
  const { dir, session, capture, summary, save } = fixture(t);
  const read = (pin, kind = "rehearsal") =>
    windowData(dir, session, pin, kind, study);
  assert.deepEqual(read(capture).summary, summary);
  assert.throws(() => read(capture, "production"));
  assert.throws(() => read(save("capture.json", { ...summary, ended: 21 })));
  assert.throws(() => read(capture), /pin/);
});
test("reject reopened, pending, edited or public SQLite counters", (t) => {
  for (const sql of [
    "update state set closed=0",
    "update counts set pending=1",
    "update counts set ok=10",
    "update counts set totalMs=0",
  ]) {
    const { dir, session, summary, path } = fixture(t);
    const db = new DatabaseSync(path);
    db.exec(sql);
    db.close();
    assert.throws(() => verifyDb(dir, session, summary));
  }
  const { dir, session, summary, path } = fixture(t);
  chmodSync(path, 0o644);
  assert.throws(() => verifyDb(dir, session, summary), /private/);
});
test("a rehearsal study cannot authorize production even with a fresh digest", (t) => {
  const { dir, save } = fixture(t);
  const pin = save("study.json", {
    schema: "rustbucket/study-v1",
    mode: "rehearse",
  });
  assert.throws(
    () => verifyStudy(dir, pin, "sql", "controlled"),
    /mode mismatch/,
  );
  assert.throws(
    () => verifyStudy(dir, pin, "../sql", "controlled"),
    /unknown project/,
  );
});
test("synthetic policy boundary: labor and volume stress veto marginal benefit", () => {
  const machine = ["linux", "x64", "test", "test", 8, "test", "test"];
  const s = {
    parallel: 8,
    ci: false,
    performance: true,
    power: "AC",
    temperatureC: 50,
    loadPerCore: 0.1,
    target: targetId(machine, 8),
  };
  const row = (mode, ns) => ({
    ns,
    before: s,
    after: s,
    slot: { block: 0, mode },
  });
  const phase = [row("original", 2e9), row("fixed", 1e9)];
  const evidence = {
    costs: { original: { medianNs: 2e9 }, fixed: { eligible: true } },
  };
  const report = {
    power: "AC",
    machine,
    exports: ["test"],
    jobs: [
      {
        spec: { id: "x", modes: ["original", "fixed"] },
        train: phase,
        validate: phase,
        rollback: phase[0],
        decision: { selected: "fixed", evidence },
        lock: { evidence },
      },
    ],
    controls: {
      schema: "rustbucket/controls-v1",
      start: s,
      end: s,
      target: s.target,
      dedicated: true,
      calibration: Array(13).fill(s),
      elapsedNs: 10e9,
    },
  };
  const policy = {
    ...example,
    days: 7,
    computeUsdPerHour: 100,
    volumeFloor: 1,
    realizableFraction: 1,
    representative: true,
    outputsReviewed: true,
  };
  const capture = {
    schema: "rustbucket/capture-v1",
    receipt: study,
    session: target,
    host: digest(JSON.stringify(machine)),
    kind: "production",
    durationMs: 7 * day,
    ended: 10 * day,
    counts: [{ job: "x", ok: 120000, failed: 0, totalMs: 240000000 }],
  };
  const run = (c) =>
    Object.values(sensitivity(report, study, c, policy, 11 * day)).map(
      (r) => r.jobs[0].selected,
    );
  assert.deepEqual(run(capture), ["fixed", "original", "original", "original"]);
  assert.deepEqual(
    run({ ...capture, kind: "rehearsal" }),
    Array(4).fill("original"),
  );
});

test("consent is checked again for each job, including expiry and altered approvals", (t) => {
  const { dir, save } = fixture(t);
  const session = save("session.json", {
    kind: "production",
    start: day,
    jobs: ["repair"],
  });
  const pin = save("plan.json", plan);
  save("authorization.json", { approval: pin, session });
  const check = (id, at) =>
    checkInvocation(dir, session, join(dir, "plan.json"), pin, id, at);
  check("repair", day + 1);
  assert.throws(() => check("includes", day + 1), /unmapped/);
  assert.throws(() => check("repair", 10 * day), /outside/);
  save("plan.json", { ...plan, latestMs: 11 * day });
  assert.throws(() => check("repair", day + 1), /pin/);
});
