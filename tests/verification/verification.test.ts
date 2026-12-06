import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { difference, canonical, groupDifferences } from "./compare.js";
import {
  generate,
  validateCorpus,
  corpusHash,
  requiredFamilies,
} from "./corpus.js";
import { complete, replayCorpus } from "./runner.js";
import { semanticDetection, patchOnce } from "./gates.js";
import { fileHash, hash, save, evidenceDirectory } from "./evidence.js";
import { auditDifferential, expectedFor } from "./audit.js";

test("V01 generator is reproducible and seed changes actual request bytes", () => {
  assert.equal(corpusHash(generate([7], 1)), corpusHash(generate([7], 1)));
  assert.notEqual(corpusHash(generate([7], 1)), corpusHash(generate([8], 1)));
  const requests = generate([7], 1).steps.filter((s) => s.kind === "request");
  assert.ok(
    requests.some(
      (s) =>
        s.bodyBase64 &&
        Buffer.from(s.bodyBase64, "base64").includes(Buffer.from([0xc3, 0x28])),
    ),
  );
  assert.ok(
    requests.some(
      (s) =>
        s.bodyBase64 &&
        Buffer.from(s.bodyBase64, "base64")
          .toString()
          .includes('"\\u0065vents"'),
    ),
  );
});
test("V02 required families and final persistence cannot silently disappear", () => {
  const corpus = generate([0], 1);
  for (const family of requiredFamilies)
    assert.throws(() =>
      validateCorpus({
        ...corpus,
        steps: corpus.steps.filter((s) => s.family !== family),
      }),
    );
  assert.throws(() => validateCorpus({ ...corpus, steps: [] }));
  assert.throws(() =>
    validateCorpus({ ...corpus, steps: [...corpus.steps, corpus.steps[0]!] }),
  );
});
test("V03 bounded nonempty distinct seeds and round budget are enforced", () => {
  for (const seeds of [
    [],
    [1, 1],
    [-1],
    [1.1],
    [2 ** 32],
    Array.from({ length: 9 }, (_, i) => i),
  ])
    assert.throws(() => generate(seeds, 1));
  for (const rounds of [0, -1, 1.5, 9, NaN])
    assert.throws(() => generate([1], rounds));
});
test("V04 corpus replay rejects URL authority injection and invalid request encoding", () => {
  const c = generate([1], 1);
  const first = c.steps[0]!;
  assert.equal(first.kind, "request");
  if (first.kind !== "request") return;
  for (const path of [
    "@example.com/",
    "http://example.com",
    "/x\r\nHost: example.com",
  ])
    assert.throws(() =>
      validateCorpus({
        ...c,
        steps: [{ ...first, path }, ...c.steps.slice(1)],
      }),
    );
  assert.throws(() =>
    validateCorpus({
      ...c,
      steps: [{ ...first, bodyBase64: "!!!" }, ...c.steps.slice(1)],
    }),
  );
});
test("V05 JSON keys are unordered; arrays, exact messages and numbers are strict", () => {
  assert.equal(difference({ a: 1, b: 2 }, { b: 2, a: 1 }), null);
  assert.equal(canonical({ a: 1, b: 2 }), canonical({ b: 2, a: 1 }));
  for (const [a, b] of [
    [
      [1, 2],
      [2, 1],
    ],
    [1, "1"],
    [1.001, 1],
    [null, {}],
    [
      { error: { message: "Malformed request." } },
      { error: { message: "malformed request" } },
    ],
  ])
    assert.ok(difference(a, b));
});
test("V06 missing and extra fields and list lengths cannot be hidden", () => {
  assert.equal(difference({ x: null }, {})?.kind, "missing-key");
  assert.equal(difference({}, { x: null })?.kind, "missing-key");
  assert.equal(difference([1], [1, 2])?.kind, "length");
});
test("V07 mismatch groups collapse array positions, preserving quoted keys and every case", () => {
  const a = difference({ events: [{ id: "a" }] }, { events: [{ id: "b" }] })!;
  const b = difference(
    { events: [{ id: "x" }, { id: "a" }] },
    { events: [{ id: "x" }, { id: "b" }] },
  )!;
  const c = difference({ "events[0]": "a" }, { "events[0]": "b" })!;
  const groups = groupDifferences([
    { target: "x", caseId: "one", difference: a },
    { target: "x", caseId: "two", difference: b },
    { target: "x", caseId: "three", difference: c },
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0]!.cases, ["one", "two"]);
});
test("V08 empty, partial, timed-out and semantically failing runs never pass", () => {
  assert.equal(complete(1, 1, 0, 0), true);
  for (const values of [
    [0, 0, 0, 0],
    [2, 1, 0, 0],
    [2, 2, 1, 0],
    [2, 2, 0, 1],
  ])
    assert.equal(
      complete(...(values as [number, number, number, number])),
      false,
    );
});
test("V09 gate classification requires the intended semantic assertion", () => {
  const result = {
    code: 1,
    signal: null,
    output:
      "not ok 1 - C14.0 malformed\n code: 'ERR_ASSERTION'\nMalformed request.",
  };
  assert.equal(
    semanticDetection(result, "^C14\\.0 ", "Malformed request."),
    true,
  );
  for (const bad of [
    { ...result, code: 0 },
    { ...result, signal: "SIGTERM" },
    { ...result, output: "SyntaxError" },
    { ...result, output: result.output.replace("C14.0", "C99.0") },
    { ...result, output: result.output.replace("ERR_ASSERTION", "ETIMEDOUT") },
    {
      ...result,
      output:
        "not ok 1 - C14.0 malformed\n code: 'ETIMEDOUT'\n" +
        "not ok 2 - C99.0 unrelated\n code: 'ERR_ASSERTION'\nMalformed request.",
    },
  ])
    assert.equal(
      semanticDetection(bad, "^C14\\.0 ", "Malformed request."),
      false,
    );
  assert.throws(() => patchOnce("same same", "same", "changed"));
  assert.throws(() => patchOnce("absent", "same", "changed"));
});
async function fixture(
  fn: (directory: string, report: string) => Promise<void>,
) {
  const directory = await mkdtemp(join(tmpdir(), "rustbucket-evidence-unit-"));
  try {
    const corpus = generate([1], 1);
    await save(join(directory, "corpus.json"), corpus);
    const entries = corpus.steps.map((step) => ({
      caseId: step.id,
      family: step.family,
      expected: expectedFor(step),
      actual: expectedFor(step),
      semanticHash: hash(canonical(expectedFor(step))),
      passed: true,
    }));
    const targets = [];
    for (const name of ["synthetic-one", "synthetic-two"]) {
      await writeFile(
        join(directory, name + ".jsonl"),
        entries.map((e) => JSON.stringify(e)).join("\n") + "\n",
      );
      targets.push({
        name,
        completed: entries.length,
        ledgerSha256: await fileHash(join(directory, name + ".jsonl")),
      });
    }
    const report = join(directory, "report.json");
    await save(report, {
      schema: "rustbucket/differential-v1",
      scope: "Synthetic audit unit fixture, not service execution evidence",
      status: "passed",
      corpusSha256: await fileHash(join(directory, "corpus.json")),
      plannedPerTarget: entries.length,
      requestsPerTarget: corpus.steps.filter((s) => s.kind === "request")
        .length,
      failures: [],
      errors: [],
      targets,
    });
    await fn(directory, report);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
test("V10 recorded cases replay byte-for-byte and tampering is refused", () =>
  fixture(async (d, report) => {
    assert.equal(
      corpusHash(await replayCorpus(report)),
      corpusHash(generate([1], 1)),
    );
    await writeFile(join(d, "corpus.json"), "{}\n");
    await assert.rejects(replayCorpus(report), /Recorded corpus changed/);
  }));
test("V11 evidence audit checks every saved case and refuses missing observations", () =>
  fixture(async (d, report) => {
    assert.equal((await auditDifferential(report)).status, "verified");
    await writeFile(join(d, "synthetic-one.jsonl"), "");
    await assert.rejects(auditDifferential(report), /ledger hash/);
  }));
test("V12 a recomputed ledger hash cannot hide a false pass or changed oracle", () =>
  fixture(async (d, report) => {
    const file = join(d, "synthetic-one.jsonl");
    const entries = (await readFile(file, "utf8"))
      .trimEnd()
      .split("\n")
      .map(
        (s) =>
          JSON.parse(s) as {
            actual: unknown;
            expected: unknown;
            semanticHash: string;
          },
      );
    entries[0]!.actual = { status: 200, body: "wrong", headers: {} };
    entries[0]!.expected = entries[0]!.actual;
    entries[0]!.semanticHash = hash(canonical(entries[0]!.actual));
    await writeFile(
      file,
      entries.map((e) => JSON.stringify(e)).join("\n") + "\n",
    );
    const r = JSON.parse(await readFile(report, "utf8")) as {
      targets: { ledgerSha256: string }[];
    };
    r.targets[0]!.ledgerSha256 = await fileHash(file);
    await save(report, r);
    await assert.rejects(auditDifferential(report), /oracle differs/);
  }));
test("V13 incomplete summaries cannot be promoted by intact artifacts", () =>
  fixture(async (_d, report) => {
    const r = JSON.parse(await readFile(report, "utf8")) as { status: string };
    r.status = "incomplete";
    await save(report, r);
    await assert.rejects(auditDifferential(report), /Cannot promote/);
  }));
test("V14 output IDs cannot escape the evidence root or overwrite a run", async () => {
  await assert.rejects(evidenceDirectory("unit", "../escape"));
  const id = `unit-collision-${process.pid}`;
  const directory = await evidenceDirectory("unit", id);
  try {
    await assert.rejects(evidenceDirectory("unit", id), /EEXIST/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("V15 changed frozen source is refused before any service launch", async () => {
  const directory = await mkdtemp(join(tmpdir(), "rustbucket-source-guard-"));
  const clone = join(directory, "clone");
  const exec = promisify(execFile);
  try {
    await exec("git", ["clone", "--local", "--quiet", process.cwd(), clone]);
    const file = join(clone, "services/typescript/src/main.ts");
    await writeFile(file, (await readFile(file, "utf8")) + "\n// drift\n");
    // The clone has no build/dependencies. The source guard must reject first,
    // not fail later due to a missing executable or pass on unchanged JS.
    const moduleUrl = new URL("./runner.js", import.meta.url).href;
    await exec(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import assert from 'node:assert/strict';
         import { targets } from ${JSON.stringify(moduleUrl)};
         await assert.rejects(targets(), /differs from frozen A/);`,
      ],
      { cwd: clone, timeout: 10_000 },
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
