import { verifyNative } from "./native.mjs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, copyFileSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, join, dirname } from "node:path";
import { createHash } from "node:crypto";

// Run the same external consumer against a checkout CLI or an installed binary.
export function verifyBinding(output, installed, packageRoot) {
  const cwd = resolve(output);
  mkdirSync(dirname(cwd), { recursive: true });
  mkdirSync(cwd);
  const root = resolve(import.meta.dirname, "..");
  const run = (name, args, stderr = "inherit") =>
    execFileSync(name, args, {
      cwd,
      encoding: "utf8",
      timeout: 300000,
      stdio: ["ignore", "pipe", stderr],
    });
  for (const file of [
    "contract.ts",
    "component.rs",
    "original.ts",
    "consumer.mts",
    "verify.mjs",
  ])
    copyFileSync(
      join(packageRoot ?? root, "examples/migration/binding", file),
      join(cwd, file),
    );
  writeFileSync(
    join(cwd, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );
  const cli = (...args) => {
    return JSON.parse(
      installed
        ? run(installed, args, "pipe")
        : run(
            process.execPath,
            [join(root, "dist/scripts/bind-migration.js"), ...args],
            "pipe",
          ),
    );
  };
  const bind = (mode) => cli(mode, "contract.ts", "component.rs", "generated");
  const preview = cli("describe", "contract.ts");
  assert.equal(preview.contract.name, "summarize");
  const gen = bind("generate");
  assert.equal(
    readFileSync(join(cwd, "generated/index.d.mts"), "utf8"),
    preview.typescript,
  );
  writeFileSync(
    join(cwd, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        module: "NodeNext",
        target: "ES2024",
        strict: true,
        exactOptionalPropertyTypes: true,
        types: [],
      },
      files: ["contract.ts", "original.ts", "consumer.mts"],
    }),
  );
  run(join(root, "node_modules/.bin/tsc"), ["-p", "tsconfig.json"]);
  const build = JSON.parse(run(process.execPath, ["generated/build.mjs"]));
  assert.equal(build.identity, gen.identity);
  const report = JSON.parse(run(process.execPath, ["verify.mjs"]));
  assert.equal(bind("check").identity, gen.identity);
  assert.equal(
    build.sha256,
    createHash("sha256")
      .update(readFileSync(join(cwd, "generated/native.node")))
      .digest("hex"),
  );
  // Second contract deliberately contains a faulty candidate for one id.
  writeFileSync(
    join(cwd, "echo.ts"),
    `export interface Envelope {
    readonly id: string;
    type: boolean;
    payload?: Array<(number | null)[]> | null;
  }
  export declare function echo(input: Envelope): Envelope;
  `,
  );
  writeFileSync(
    join(cwd, "echo.rs"),
    `use crate::model::Envelope;
pub fn run(mut input: Envelope) -> Result<Envelope, String> {
    if input.id == "fault" {
        input.r#type = !input.r#type;
    }
    Ok(input)
}
`,
  );
  const echo = (mode) => cli(mode, "echo.ts", "echo.rs", "roundtrip");
  const second = echo("generate");
  const receipt = JSON.parse(run(process.execPath, ["roundtrip/build.mjs"]));
  assert.equal(second.identity, receipt.identity);
  assert.notEqual(second.identity, gen.identity);
  assert.equal(echo("check").identity, receipt.identity);
  const roundtrip = JSON.parse(
    run(process.execPath, [
      "--input-type=module",
      "-e",
      `
    import assert from "node:assert/strict";
    import { createBinding } from "./roundtrip/index.mjs";
    const api = createBinding((x) => structuredClone(x));
    const base = {id:"abc", type:true};
    const cases = [base, {...base, payload:null}, {...base, payload:[]},
      {...base, payload:[[], [null,-0,Number.MIN_VALUE,Number.MAX_VALUE]]}];
    const pair = input => ({input, expected:structuredClone(input)});
    assert.equal(api.enable(cases.map(pair)).owner,"rust");
    for (const input of cases) assert.deepEqual(api.call(input),input);
    const bad = {...base, id:"fault"};
    assert.deepEqual(api.enable([pair(bad)]),{owner:"typescript",reason:"verification-failed",checked:0});
    assert.deepEqual(api.call(bad),bad);
    console.log(JSON.stringify({comparisons:cases.length, rejectedMismatch:api.status()}));
  `,
    ]),
  );
  const evidence = {
    ...report,
    native: verifyNative(cwd, cli),
    build,
    roundtrip: { ...roundtrip, build: receipt },
  };
  writeFileSync(
    join(cwd, "evidence.json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  return evidence;
}
