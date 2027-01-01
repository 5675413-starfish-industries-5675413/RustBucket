import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const root = resolve(process.argv[2]);
mkdirSync(root);
for (const dir of ["app", "base"]) {
  const app = join(root, dir);
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), '{"type":"module"}');
  writeFileSync(
    join(app, "normalize.ts"),
    "export const clean = (s: string) => s.trim();\n",
  );
  writeFileSync(
    join(app, "run.mjs"),
    'import {clean} from "./normalize.ts"; import {writeFileSync} from "node:fs"; writeFileSync(process.argv[3],clean(process.argv[2]));',
  );
  writeFileSync(
    join(app, "test.mjs"),
    'import assert from "node:assert/strict"; import {clean} from "./normalize.ts"; assert.equal(clean("  hi  "),"hi"); assert.equal(clean("　猫　"),"猫");',
  );
}
