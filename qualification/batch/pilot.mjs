import { arms, stage, launch, workloads } from "./measure.mjs";
import { save } from "../implementation/common.mjs";
import { join, dirname } from "node:path";
import { realpathSync } from "node:fs";
import assert from "node:assert/strict";
const root = dirname(realpathSync(process.argv[2])),
  out = realpathSync(process.argv[3]),
  folder = join(root, process.argv[4]);
stage(root, folder);
let i = 0;
for (const job of Object.keys(workloads)) {
  let ref;
  for (const arm of arms) {
    const row = launch(root, out, folder, { arm, job, block: -1 }, i);
    save(join(folder, i++ + ".json"), row);
    const obs = [row.stdout, row.stderr, row.render?.digest];
    console.log(
      job,
      arm,
      Math.round(row.ns / 1e6),
      row.trace.map((t) => [t.calls, t.native, t.js, t.loads]),
    );
    ref ??= obs;
    assert.deepEqual(obs, ref);
  }
}
