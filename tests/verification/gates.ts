/** Synthetic mutations of copied compiled code; never edits a service or baseline. */
import { cp, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { execFile } from "node:child_process";
import {
  evidenceDirectory,
  errorText,
  fileHash,
  provenance,
  save,
} from "./evidence.js";

export const mutations = [
  {
    id: "wrong-error-message",
    file: "errors.js",
    before: "export class ApiError",
    after: 'errors.bad_request.message = "wrong";\nexport class ApiError',
    pattern: "^C14\\.0 ",
    assertion: "Malformed request.",
  },
  {
    id: "utf16-instead-of-utf8-limit",
    file: "validation.js",
    before: "Buffer.byteLength(v.message) > 2048",
    after: "v.message.length > 2048",
    pattern: "^C04\\.33 ",
    assertion: "201 !== 422",
  },
  {
    id: "duplicate-json-key-accepted",
    file: "validation.js",
    before: "!keys || keys.has(value)",
    after: "!keys",
    pattern: "^C14\\.",
    assertion: "ERR_ASSERTION",
  },
  {
    id: "partial-batch-committed",
    file: "workers/core.js",
    before: 'db.exec("ROLLBACK")',
    after: 'db.exec("COMMIT")',
    pattern: "^C09 ",
    assertion: "ERR_ASSERTION",
  },
  {
    id: "wrong-tie-order",
    file: "validation.js",
    before: "id COLLATE BINARY DESC",
    after: "id COLLATE BINARY ASC",
    pattern: "^C11 ",
    assertion: "ERR_ASSERTION",
  },
  {
    id: "acknowledges-without-persisting",
    file: "workers/core.js",
    before: "insert.run(e.id, e.timestamp_ms, e.service, e.level, e.message);",
    after: "void e; // synthetic omission of persistence",
    pattern: "^C01 ",
    assertion: "ERR_ASSERTION",
  },
] as const;

// A compile, readiness or timeout failure is not evidence that a semantic gate worked.
export function semanticDetection(
  result: { code: number | null; signal: string | null; output: string },
  pattern: string,
  assertion: string,
) {
  return (
    result.code === 1 &&
    result.signal === null &&
    result.output
      .split(/(?=^(?:not ok |ok |# Subtest:|1\.\.))/m)
      .some(
        (block) =>
          new RegExp(`^not ok \\d+ - (?:${pattern.replace(/^\^/, "")})`).test(
            block,
          ) &&
          /code: ['"]ERR_ASSERTION['"]/.test(block) &&
          block.includes(assertion),
      )
  );
}
export function patchOnce(text: string, before: string, after: string) {
  if (text.split(before).length !== 2)
    throw new Error(`Mutation anchor is not unique: ${before}`);
  return text.replace(before, after);
}
function contract(binary: string, pattern: string) {
  return new Promise<{
    code: number | null;
    signal: string | null;
    output: string;
  }>((resolveRun) => {
    execFile(
      process.execPath,
      [
        "--test",
        "--test-reporter=tap",
        "--test-name-pattern",
        pattern,
        "dist/tests/contract/api.test.js",
      ],
      {
        env: {
          ...process.env,
          RUSTBUCKET_TARGET: "typescript",
          RUSTBUCKET_BINARY: binary,
        },
        timeout: 120_000,
        maxBuffer: 8 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        resolveRun({
          code: error
            ? typeof error.code === "number"
              ? error.code
              : null
            : 0,
          signal: error?.signal ?? null,
          output: stdout + stderr,
        });
      },
    );
  });
}
export async function gateSelfTest(id?: string) {
  const directory = await evidenceDirectory("gates", id);
  const report = {
    schema: "rustbucket/gate-selftest-v1",
    status: "incomplete",
    directory,
    scope:
      "Synthetic compiled TypeScript mutants tested by unchanged external contract assertions; not benchmark evidence",
    provenance: await provenance(),
    control: false,
    controlLogSha256: null as string | null,
    mutations: [] as {
      id: string;
      detected: boolean;
      testPattern: string;
      file: string;
      originalSha256: string;
      mutantSha256: string;
      log: string;
      logSha256: string;
    }[],
    error: null as string | null,
  };
  const manifest = join(directory, "report.json");
  await save(manifest, report);
  try {
    const selected = mutations.map((m) => m.pattern).join("|");
    const control = await contract(
      resolve("services/typescript/dist/main.js"),
      selected,
    );
    await writeFile(join(directory, "control.tap"), control.output);
    if (control.code !== 0 || !/#[ ]pass [1-9]/.test(control.output))
      throw new Error("Unmodified control did not pass selected assertions");
    report.control = true;
    report.controlLogSha256 = await fileHash(join(directory, "control.tap"));
    for (const mutation of mutations) {
      const clone = join(directory, mutation.id);
      await cp("services/typescript/dist", clone, { recursive: true });
      const path = join(clone, mutation.file);
      const originalSha256 = await fileHash(path);
      const before = await readFile(path, "utf8");
      await writeFile(path, patchOnce(before, mutation.before, mutation.after));
      const result = await contract(join(clone, "main.js"), mutation.pattern);
      const log = `${mutation.id}.tap`;
      await writeFile(join(directory, log), result.output);
      const detected = semanticDetection(
        result,
        mutation.pattern,
        mutation.assertion,
      );
      report.mutations.push({
        id: mutation.id,
        detected,
        testPattern: mutation.pattern,
        file: mutation.file,
        originalSha256,
        mutantSha256: await fileHash(path),
        log,
        logSha256: await fileHash(join(directory, log)),
      });
      await save(manifest, report);
      if (!detected)
        throw new Error(
          `Expected semantic assertion did not catch ${mutation.id}`,
        );
    }
    report.status = "passed";
  } catch (error) {
    report.status = "failed";
    report.error = errorText(error);
    throw error;
  } finally {
    await save(manifest, report);
    console.log(
      JSON.stringify({
        gateSelfTest: report.status,
        detected: report.mutations.filter((m) => m.detected).length,
        report: manifest,
      }),
    );
  }
  return report;
}
