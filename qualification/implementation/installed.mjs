import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
export function verifyImplementation(cwd, env) {
  const cli = (...args) =>
    JSON.parse(
      execFileSync("rustbucket-implement", args, {
        cwd,
        env,
        timeout: 300000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "inherit"],
      }),
    );
  const app = join(cwd, "implementation");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ type: "module" }));
  const source = join(app, "sample.ts");
  const original =
    'export function escapeText(s: string){ return s.replace(/[<>]/g, "[$&]"); }\n';
  writeFileSync(source, original);
  const root = join(cwd, "candidates");
  const { candidate } = cli("generate", app, "sample.ts", root, "escapeText");
  const { verified, results } = cli("build", app, root, candidate, "sample.ts");
  assert.ok(results.escapeText.cases > 600);
  cli("apply", app, root, candidate, verified);
  try {
    const trace = join(cwd, "local-trace.jsonl");
    const probe =
      'import {escapeText} from "./sample.ts"; import assert from "node:assert/strict"; assert.equal(escapeText("a<>"),"a[<][>]");';
    execFileSync(process.execPath, ["--input-type=module", "-e", probe], {
      cwd: app,
      env,
    });
    execFileSync(
      process.execPath,
      [
        "--import",
        pathToFileURL(join(root, "route.mjs")).href,
        "--input-type=module",
        "-e",
        probe,
      ],
      {
        cwd: app,
        env: {
          ...env,
          RB_GENERATED_TRACE: trace,
          RB_CANDIDATE_PIN: candidate,
          RB_VERIFIED_PIN: verified,
        },
      },
    );
    assert.deepEqual(JSON.parse(readFileSync(trace)), {
      escapeText: { calls: 1, fallback: 0 },
    });
  } finally {
    cli("rollback", app, root, candidate);
  }
  assert.equal(readFileSync(source, "utf8"), original);
  return {
    candidate,
    verified,
    cases: results.escapeText.cases,
    rollback: true,
  };
}
