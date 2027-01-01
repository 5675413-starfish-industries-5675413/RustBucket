import assert from "node:assert/strict";
import { join, resolve } from "node:path";
import { readFileSync, lstatSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import {
  day,
  pinned,
  start,
  run,
  workflowReport,
} from "../../distribution/implement/capture.mjs";
import { digest } from "../../distribution/implement/profile.mjs";
import { evaluate } from "../../distribution/implement/economics.mjs";
import { issues } from "../../distribution/implement/controls.mjs";
import { save } from "../implementation/common.mjs";
import priceTemplate from "../../examples/migration/economics/costs.json" with { type: "json" };
import workloads from "./workloads.json" with { type: "json" };

const sha = /^[a-f0-9]{64}$/;
export function verifyStudy(root, pin, key, mode) {
  assert.ok(Object.hasOwn(workloads, key), "unknown project");
  const study = pinned(join(root, "study.json"), pin);
  assert.equal(study.schema, "rustbucket/study-v1");
  assert.equal(study.mode, mode, "study mode mismatch");
  const target = study.before.reading.target;
  for (const state of [study.before, study.after]) {
    assert.equal(state.reading.target, target);
    assert.deepEqual(state.machine, study.before.machine);
    if (mode === "controlled") {
      assert.deepEqual(state.issues, []);
      assert.deepEqual(issues(state.machine, state.reading), []);
      assert.deepEqual(state.tools, study.before.tools);
    }
  }
  const file = join(root, key, "evidence.json"),
    receipt = study.receipts[key];
  const report = workflowReport(file, receipt);
  assert.deepEqual(report.machine, study.before.machine);
  assert.equal(report.controls.target, mode === "controlled" ? target : null);
  assert.equal(
    report.adapter,
    digest(
      readFileSync(resolve(import.meta.dirname, "../strategy", key + ".mjs")),
    ),
  );
  assert.deepEqual(report.tests.original, workloads[key].tests);
  assert.deepEqual(
    Object.fromEntries(report.jobs.map((j) => [j.spec.id, j.spec.inputs])),
    workloads[key].inputs,
  );
  const independent = study.independent[key];
  assert.equal(independent.rollback, report.jobs.length);
  for (const j of report.jobs)
    assert.equal(independent.jobs[j.spec.id].selected, j.decision.selected);
  return { target, file, receipt, report };
}

export function template(key, study, target) {
  return {
    schema: "rustbucket/approval-v1",
    study,
    target,
    key,
    consent: null,
    pricing: null,
    mapping: Object.fromEntries(
      Object.keys(workloads[key].inputs).map((id) => [id, null]),
    ),
    earliestMs: null,
    latestMs: null,
  };
}
export function review(plan, key, pin, target, when) {
  const expected = template(key, pin, target);
  assert.deepEqual(
    Object.keys(plan.mapping).sort(),
    Object.keys(expected.mapping).sort(),
    "job mapping mismatch",
  );
  const refs = [plan.consent, plan.pricing, ...Object.values(plan.mapping)];
  for (const ref of refs) {
    assert.match(ref, sha, "missing review digest");
    assert.ok(new Set(ref).size > 1, "placeholder digest");
  }
  assert.equal(new Set(refs).size, refs.length, "reused review digest");
  const { earliestMs, latestMs, consent, pricing, mapping } = plan;
  assert.deepEqual(
    plan,
    { ...expected, earliestMs, latestMs, consent, pricing, mapping },
    "approval mismatch",
  );
  assert.ok(
    [earliestMs, latestMs, when].every(Number.isSafeInteger) &&
      earliestMs > 0 &&
      when >= earliestMs &&
      when + 7 * day <= latestMs &&
      latestMs - earliestMs <= 90 * day,
    "outside approved window",
  );
}

export function verifyDb(dir, session, summary) {
  const path = join(dir, "counts.sqlite");
  for (const f of [dir, path]) {
    const s = lstatSync(f);
    assert.ok(
      (f === dir ? s.isDirectory() : s.isFile() && s.nlink === 1) &&
        s.uid === process.getuid() &&
        !(s.mode & 0o077),
      "private counter store required",
    );
  }
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA trusted_schema=OFF");
    assert.equal(
      db.prepare("PRAGMA integrity_check").get().integrity_check,
      "ok",
    );
    assert.deepEqual(
      db
        .prepare("SELECT * FROM state")
        .all()
        .map((r) => ({ ...r })),
      [{ pin: session, closed: 1 }],
    );
    const rows = db
      .prepare("SELECT * FROM counts ORDER BY rowid")
      .all()
      .map((r) => ({ ...r }));
    assert.deepEqual(
      rows,
      summary.counts.map((c) => ({ ...c, pending: 0 })),
      "aggregate drift",
    );
  } finally {
    db.close();
  }
}
export function windowData(dir, sessionPin, capturePin, kind, receipt) {
  const session = pinned(join(dir, "session.json"), sessionPin);
  const summary = pinned(join(dir, "capture.json"), capturePin);
  assert.equal(session.schema, "rustbucket/session-v1");
  assert.equal(summary.session, sessionPin);
  assert.equal(session.start, summary.ended - summary.durationMs);
  assert.deepEqual(
    session.jobs,
    summary.counts.map((c) => c.job),
  );
  assert.equal(session.host, summary.host);
  for (const obj of [session, summary]) {
    assert.equal(obj.receipt, receipt);
    assert.equal(obj.kind, kind);
  }
  verifyDb(dir, sessionPin, summary);
  return { session, summary };
}
export function sensitivity(report, receipt, summary, costs, now) {
  const scenarios = {
    base: costs,
    fixedCompute: { ...costs, realizableFraction: 0 },
    halfVolume: { ...costs, volumeFloor: costs.volumeFloor / 2 },
    doubleLabor: {
      ...costs,
      engineeringUsdPerHour: costs.engineeringUsdPerHour * 2,
    },
  };
  const result = {};
  for (const [name, policy] of Object.entries(scenarios)) {
    result[name] = evaluate(report, receipt, summary, policy, now);
  }
  return result;
}

export function checkPricing(p) {
  function shape(obj, example) {
    assert.deepEqual(
      Object.keys(obj).sort(),
      Object.keys(example).sort(),
      "cost fields mismatch",
    );
    for (const [key, value] of Object.entries(example)) {
      if (typeof value === "object") shape(obj[key], value);
      if (typeof value === "number")
        assert.ok(
          Number.isFinite(obj[key]) && obj[key] >= 0 && obj[key] <= 1e6,
          "invalid cost",
        );
    }
  }
  shape(p, priceTemplate);
  assert.notDeepEqual(p, priceTemplate, "replace example prices");
  assert.ok(Number.isInteger(p.days) && p.days >= 1 && p.days <= 1095);
  assert.ok(p.computeUsdPerHour > 0 && p.computeUsdPerHour <= 10000);
  assert.ok(p.volumeFloor <= 1 && p.realizableFraction <= 1);
  assert.equal(p.schema, "rustbucket/costs-v1");
  assert.equal(
    p.representative,
    false,
    "coverage must be reviewed after capture",
  );
  assert.equal(
    p.outputsReviewed,
    false,
    "outputs must be reviewed after capture",
  );
  assert.ok(
    p.engineeringUsdPerHour > 0 && p.engineeringUsdPerHour <= 5000,
    "double-labor scenario exceeds model range",
  );
  assert.ok(p.volumeFloor / 2 > 0, "invalid volume floor");
}
function main([cmd, root, pin, key, ...args]) {
  const dry = cmd === "replay";
  const { target, file, receipt, report } = verifyStudy(
    root,
    pin,
    key,
    dry ? "rehearse" : "controlled",
  );
  if (cmd === "template" && args.length === 0)
    return template(key, pin, target);
  if (cmd === "open") {
    const [dir, planFile, planPin, costFile, flag] = args;
    assert.ok(
      flag === "--opt-in-production" && args.length === 5,
      "production consent required",
    );
    const approval = pinned(planFile, planPin);
    review(approval, key, pin, target, Date.now());
    checkPricing(pinned(costFile, approval.pricing));
    const session = start(dir, file, receipt, flag);
    save(join(dir, "authorization.json"), {
      approval: planPin,
      session: session.pin,
    });
    return session;
  }
  const [
    dir,
    sessionPin,
    capturePin,
    costFile,
    costPin,
    planFile,
    planPin,
    attest,
  ] = args;
  assert.ok(
    (dry && args.length === 5) ||
      (cmd === "report" &&
        attest === "--coverage-and-outputs-reviewed" &&
        args.length === 8),
    "invalid report arguments",
  );
  const { session, summary } = windowData(
    dir,
    sessionPin,
    capturePin,
    dry ? "rehearsal" : "production",
    receipt,
  );
  const costs = pinned(costFile, costPin);
  if (!dry) {
    const plan = pinned(planFile, planPin);
    review(plan, key, pin, target, session.start);
    assert.equal(plan.pricing, costPin);
    assert.ok(summary.ended <= plan.latestMs, "capture past approval");
    assert.deepEqual(
      JSON.parse(readFileSync(join(dir, "authorization.json"))),
      { approval: planPin, session: sessionPin },
    );
    checkPricing(costs);
    costs.representative = true;
    costs.outputsReviewed = true;
  }
  const scenarios = sensitivity(report, receipt, summary, costs, Date.now());
  return {
    schema: "rustbucket/production-review-v1",
    key,
    study: pin,
    approval: planPin ?? null,
    costPin,
    capturePin,
    sessionPin,
    scenarios,
  };
}
export function checkInvocation(dir, sessionPin, planFile, planPin, job, now) {
  const plan = pinned(planFile, planPin);
  const session = pinned(join(dir, "session.json"), sessionPin);
  assert.equal(session.kind, "production");
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "authorization.json"))), {
    approval: planPin,
    session: sessionPin,
  });
  assert.ok(
    session.jobs.includes(job) && Object.hasOwn(plan.mapping, job),
    "unmapped job",
  );
  assert.ok(
    now >= session.start && now >= plan.earliestMs && now < plan.latestMs,
    "outside approved window",
  );
}
if (import.meta.main) {
  if (process.argv[2] === "run") {
    const [dir, session, plan, pin, job, ...cmd] = process.argv.slice(3);
    checkInvocation(dir, session, plan, pin, job, Date.now());
    process.exitCode = await run(dir, session, job, ...cmd);
  } else console.log(JSON.stringify(main(process.argv.slice(2))));
}
