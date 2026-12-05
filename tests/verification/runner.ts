import assert from "node:assert/strict";
import { auditDifferential, expectedFor } from "./audit.js";
import { appendFile, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { createRequire } from "node:module";
import Database from "better-sqlite3";
import { Service, type Launch } from "../harness/process.js";
import { inspect } from "../harness/inspect.js";
import {
  canonical,
  difference,
  groupDifferences,
  type Difference,
} from "./compare.js";
import { generate, validateCorpus, type Corpus, type Reply } from "./corpus.js";
import {
  evidenceDirectory,
  errorText,
  fileHash,
  git,
  hash,
  provenance,
  save,
} from "./evidence.js";

export interface Target {
  name: string;
  launch: Launch;
  hashes: Record<string, string>;
  identity: string;
}
async function treeHashes(directory: string, files: string[]) {
  const hashes: Record<string, string> = {};
  for (const file of files)
    hashes[file] = await fileHash(join(directory, file));
  return hashes;
}
export async function targets(frozenRoot?: string): Promise<Target[]> {
  assert.equal(
    await git(
      "diff",
      "041d5eaed0c1330e7dcde175afb576dc90ef49f0",
      "--",
      "services/typescript/src",
      "services/typescript/package.json",
      "services/typescript/tsconfig.json",
    ),
    "",
    "TypeScript source/configuration differs from frozen A",
  );
  const evidence = JSON.parse(
    await git(
      "show",
      "041d5eaed0c1330e7dcde175afb576dc90ef49f0:docs/evidence/typescript-runtime.json",
    ),
  ) as { hashes: Record<string, string> };
  // The tag pins portable artifacts. Record this host's native runtime below;
  // correctness checks do not establish a matched A/B benchmark environment.
  const tsHashes = await treeHashes(".", Object.keys(evidence.hashes));
  assert.deepEqual(
    tsHashes,
    evidence.hashes,
    "TypeScript does not match frozen A source/build",
  );
  const nativeRequire = createRequire(import.meta.url);
  const probe = new Database(":memory:");
  probe.close();
  const addons = Object.keys(nativeRequire.cache).filter(
    (path) => path.includes("/better-sqlite3/") && path.endsWith(".node"),
  );
  assert.equal(
    addons.length,
    1,
    "Require one identifiable native SQLite addon",
  );
  tsHashes["host/node"] = await fileHash(process.execPath);
  tsHashes["host/sqlite-addon"] = await fileHash(addons[0]!);
  const result: Target[] = [
    {
      name: "A-typescript",
      identity: "041d5eaed0c1330e7dcde175afb576dc90ef49f0",
      launch: {
        command: process.execPath,
        args: [resolve("services/typescript/dist/main.js")],
      },
      hashes: tsHashes,
    },
    {
      name: "M2-rust",
      identity: "maintenance-0.1.2",
      launch: { command: resolve("target/release/rustbucket"), args: [] },
      hashes: await treeHashes(".", [
        "target/release/rustbucket",
        "Cargo.lock",
        "services/rust/Cargo.toml",
      ]),
    },
  ];
  const cargo = await readFile("services/rust/Cargo.toml", "utf8");
  assert.match(
    cargo,
    /^version = "0\.1\.2"$/m,
    "Update the explicitly versioned target identity before testing another variant",
  );
  if (frozenRoot) {
    const root = resolve(frozenRoot);
    assert.equal(
      await git("-C", root, "rev-parse", "HEAD"),
      "a9fe4b08215db3b34df6fa135993efa65f9d403b",
    );
    assert.equal(await git("-C", root, "status", "--porcelain"), "");
    const expected = JSON.parse(
      await git(
        "show",
        "8d3aa36d30137a3dde5ec7de3c352c96a36438ed:docs/evidence/rust-runtime.json",
      ),
    ) as { hashes: Record<string, string> };
    const hashes = await treeHashes(root, Object.keys(expected.hashes));
    assert.deepEqual(
      hashes,
      expected.hashes,
      "Frozen B source/build hash mismatch",
    );
    result.push({
      name: "B-rust-frozen",
      identity: "8d3aa36d30137a3dde5ec7de3c352c96a36438ed",
      launch: { command: join(root, "target/release/rustbucket"), args: [] },
      hashes,
    });
  }
  return result;
}
export function complete(
  planned: number,
  completed: number,
  failures: number,
  errors: number,
) {
  return planned > 0 && completed === planned && failures === 0 && errors === 0;
}
export async function replayCorpus(reportPath: string): Promise<Corpus> {
  const report = JSON.parse(await readFile(reportPath, "utf8")) as {
    schema: string;
    corpusSha256: string;
  };
  assert.equal(report.schema, "rustbucket/differential-v1");
  const corpusPath = join(dirname(reportPath), "corpus.json");
  assert.equal(
    await fileHash(corpusPath),
    report.corpusSha256,
    "Recorded corpus changed",
  );
  const corpus = JSON.parse(await readFile(corpusPath, "utf8")) as Corpus;
  validateCorpus(corpus);
  return corpus;
}
export async function runDifferential(
  options: { id?: string; corpus?: Corpus; frozenRoot?: string } = {},
) {
  const directory = await evidenceDirectory("differential", options.id);
  const manifest = join(directory, "report.json");
  const corpus = options.corpus ?? generate();
  validateCorpus(corpus);
  await save(join(directory, "corpus.json"), corpus);
  const failures: {
    target: string;
    caseId: string;
    family: string;
    difference: Difference;
  }[] = [];
  const errors: { target: string; caseId: string | null; error: string }[] = [];
  const report = {
    schema: "rustbucket/differential-v1",
    status: "incomplete",
    directory,
    scope:
      "Synthetic, sequential contract/state testing, not a benchmark or concurrency proof",
    corpusSha256: await fileHash(join(directory, "corpus.json")),
    provenance: await provenance(),
    plannedPerTarget: corpus.steps.length,
    requestsPerTarget: corpus.steps.filter((s) => s.kind === "request").length,
    families: Object.fromEntries(
      [...new Set(corpus.steps.map((s) => s.family))]
        .sort()
        .map((f) => [f, corpus.steps.filter((s) => s.family === f).length]),
    ),
    targets: [] as {
      name: string;
      identity: string;
      hashes: Record<string, string>;
      completed: number;
      storage: unknown[];
      ledgerSha256: string | null;
    }[],
    failures,
    errors,
    groups: [] as ReturnType<typeof groupDifferences>,
  };
  await save(manifest, report);
  try {
    const launches = await targets(options.frozenRoot);
    const first: string[] = [];
    for (const target of launches) {
      const services: Service[] = [];
      let active: Service | undefined;
      let caseId: string | null = null;
      const ledger = join(directory, `${target.name}.jsonl`);
      const result = {
        name: target.name,
        identity: target.identity,
        hashes: target.hashes,
        completed: 0,
        storage: [] as unknown[],
        ledgerSha256: null as string | null,
      };
      report.targets.push(result);
      try {
        active = await Service.start(target.launch);
        services.push(active);
        result.storage = active.diagnostics
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { event?: string })
          .filter((d) => d.event === "storage_ready");
        for (const [index, step] of corpus.steps.entries()) {
          caseId = step.id;
          let expected: unknown, actual: unknown;
          if (step.kind === "request") {
            const response = await active.request(
              step.method,
              step.path,
              step.bodyBase64 === undefined
                ? undefined
                : Buffer.from(step.bodyBase64, "base64"),
              step.headers,
            );
            const headers: Record<string, string> = {};
            for (const key of Object.keys(step.expected.headers)) {
              const value = response.headers.get(key) ?? "";
              headers[key] =
                key === "content-type" &&
                /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(value)
                  ? "json"
                  : value;
            }
            expected = step.expected;
            actual = {
              status: response.status,
              body: response.body,
              headers,
            } satisfies Reply;
          } else {
            const exit = await active.stop();
            if (exit.code !== 0 || exit.signal !== null)
              throw new Error(
                `Unexpected service exit: ${JSON.stringify(exit)}`,
              );
            const db = await inspect(active.db);
            expected = expectedFor(step);
            actual = {
              rows: db.rows,
              integrity: db.integrity,
              user_version: db.user_version,
              page_size: db.page_size,
              journal_mode: db.journal_mode,
              indexes: db.indexes,
            };
          }
          const d = difference(expected, actual);
          if (d)
            failures.push({
              target: target.name,
              caseId,
              family: step.family,
              difference: d,
            });
          const semanticHash = hash(canonical(actual));
          if (report.targets.length === 1) first.push(semanticHash);
          else if (
            first[index] !== undefined &&
            first[index] !== semanticHash &&
            !d
          )
            failures.push({
              target: target.name,
              caseId,
              family: step.family,
              difference: {
                path: "$",
                groupPath: "$",
                kind: "cross-target",
                expected: first[index],
                actual: semanticHash,
              },
            });
          await appendFile(
            ledger,
            JSON.stringify({
              caseId,
              family: step.family,
              expected,
              actual,
              semanticHash,
              passed: !d,
            }) + "\n",
          );
          result.completed++;
          if (step.kind === "checkpoint" && index !== corpus.steps.length - 1) {
            active = await Service.start(target.launch, {
              db: services[0]!.db,
            });
            services.push(active);
          }
        }
      } catch (error) {
        errors.push({ target: target.name, caseId, error: errorText(error) });
      } finally {
        for (const service of services.reverse()) {
          try {
            await service.cleanup();
          } catch (error) {
            errors.push({
              target: target.name,
              caseId,
              error: errorText(error),
            });
          }
        }
        try {
          result.ledgerSha256 = await fileHash(ledger);
        } catch {
          /* Failure before any observation remains a failed run. */
        }
        await save(manifest, report);
      }
    }
    assert.equal(
      await fileHash(join(directory, "corpus.json")),
      report.corpusSha256,
      "Corpus changed during run",
    );
    if (
      report.targets.length < 2 ||
      !report.targets.every((t) =>
        complete(
          corpus.steps.length,
          t.completed,
          failures.filter((f) => f.target === t.name).length,
          errors.filter((e) => e.target === t.name).length,
        ),
      )
    )
      throw new Error(
        "Differential gate failed; see preserved report and ledgers",
      );
    report.status = "passed";
    await save(manifest, report);
    await auditDifferential(manifest);
  } catch (error) {
    report.status = "failed";
    errors.push({ target: "runner", caseId: null, error: errorText(error) });
    throw error;
  } finally {
    report.groups = groupDifferences(failures);
    await save(manifest, report);
    console.log(
      JSON.stringify({
        differential: report.status,
        targets: report.targets.length,
        requestsPerTarget: report.requestsPerTarget,
        mismatches: failures.length,
        executionErrors: errors.length,
        report: manifest,
      }),
    );
  }
  return report;
}
