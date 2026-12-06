/** Independently recheck saved observations; a green summary alone is insufficient. */
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { canonical } from "./compare.js";
import { validateCorpus, type Corpus, type Step } from "./corpus.js";
import { fileHash, hash } from "./evidence.js";
export function expectedFor(step: Step): unknown {
  return step.kind === "request"
    ? step.expected
    : {
        rows: step.rows,
        integrity: "ok",
        user_version: 1,
        page_size: 4096,
        journal_mode: "wal",
        indexes: [
          "idx_logs_level_time_id",
          "idx_logs_service_level_time_id",
          "idx_logs_service_time_id",
          "idx_logs_time_id",
        ],
      };
}
export async function auditDifferential(path: string) {
  const directory = dirname(path);
  const report = JSON.parse(await readFile(path, "utf8")) as {
    schema: string;
    status: string;
    corpusSha256: string;
    plannedPerTarget: number;
    requestsPerTarget: number;
    failures: unknown[];
    errors: unknown[];
    targets: { name: string; completed: number; ledgerSha256: string }[];
  };
  assert.equal(report.schema, "rustbucket/differential-v1");
  assert.equal(
    report.status,
    "passed",
    "Cannot promote an incomplete/failed run",
  );
  assert.deepEqual(report.failures, []);
  assert.deepEqual(report.errors, []);
  assert.equal(
    await fileHash(join(directory, "corpus.json")),
    report.corpusSha256,
    "Corpus hash changed",
  );
  const corpus = JSON.parse(
    await readFile(join(directory, "corpus.json"), "utf8"),
  ) as Corpus;
  validateCorpus(corpus);
  assert.equal(report.plannedPerTarget, corpus.steps.length);
  assert.equal(
    report.requestsPerTarget,
    corpus.steps.filter((s) => s.kind === "request").length,
  );
  assert.ok(report.targets.length >= 2);
  assert.equal(
    new Set(report.targets.map((t) => t.name)).size,
    report.targets.length,
  );
  let observations = 0;
  for (const target of report.targets) {
    assert.match(target.name, /^[A-Za-z0-9_-]+$/);
    assert.equal(target.completed, corpus.steps.length);
    const ledger = join(directory, target.name + ".jsonl");
    assert.equal(
      await fileHash(ledger),
      target.ledgerSha256,
      "Observation ledger hash changed",
    );
    const text = await readFile(ledger, "utf8");
    assert.ok(text.endsWith("\n"));
    const lines = text.trimEnd().split("\n");
    assert.equal(lines.length, corpus.steps.length);
    for (const [i, line] of lines.entries()) {
      const entry = JSON.parse(line) as {
        caseId: string;
        family: string;
        expected: unknown;
        actual: unknown;
        semanticHash: string;
        passed: boolean;
      };
      const step = corpus.steps[i]!;
      assert.equal(entry.caseId, step.id);
      assert.equal(entry.family, step.family);
      assert.equal(
        canonical(entry.expected),
        canonical(expectedFor(step)),
        "Ledger oracle differs from corpus",
      );
      assert.equal(
        canonical(entry.actual),
        canonical(entry.expected),
        "Saved observation contradicts pass",
      );
      assert.equal(hash(canonical(entry.actual)), entry.semanticHash);
      assert.equal(entry.passed, true);
      observations++;
    }
  }
  return {
    status: "verified" as const,
    targets: report.targets.length,
    observations,
    corpusSha256: report.corpusSha256,
  };
}
