import assert from "node:assert/strict";
import { hash, pathName } from "./decision/protocol.mjs";

export function validateRecipe(recipe) {
  assert.equal(recipe.schema, "rustbucket/orchestration-v1");
  for (const file of [
    recipe.library,
    recipe.source,
    recipe.target.file,
    recipe.target.fixtures,
    ...recipe.inputs,
  ])
    pathName(file);
  assert.match(recipe.application, /^[a-zA-Z0-9._-]{1,100}$/);
  assert.equal(recipe.target.binding, "generated");
  assert.equal(recipe.target.optimized, true, "require optimized control");
  assert.ok(recipe.inputs.length <= 64);
  return [
    "recipe.json",
    "prepare.mjs",
    "verify.mjs",
    "contract.ts",
    "component.rs",
    ...recipe.inputs,
  ];
}

export function propose(recipe, scan, report) {
  const sources = scan.candidates.filter(
    (c) => c.file === recipe.source && c.name === recipe.symbol,
  );
  assert.equal(sources.length, 1, "missing or ambiguous library symbol");
  const eligible = report.ranked.filter((c) => !c.reasons.length);
  const first = eligible[0];
  assert.ok(
    first &&
      first.file === recipe.target.file &&
      first.name === recipe.target.name,
    "reviewed component must lead eligible profile",
  );
  return {
    schema: "rustbucket/proposal-v1",
    application: recipe.application,
    source: sources[0],
    digest: scan.sources[recipe.source],
    candidate: first,
    alternatives: eligible.slice(1).map((c) => c.id),
    review: recipe.target,
    obligations: [
      "Preserve original tests and output",
      "Compare optimized TypeScript and wrapped controls",
      "Verify opt-in dispatch, failed activation and rollback",
      "No automatic production cutover",
    ],
  };
}

export function compare(base, current, stage) {
  assert.ok(["baseline", "adoption", "rollback"].includes(stage));
  assert.equal(current.stage, stage);
  for (const key of ["passes", "checks"])
    assert.ok(Number.isSafeInteger(current[key]) && current[key] > 0);
  assert.ok(Number.isSafeInteger(current.pending) && current.pending >= 0);
  assert.equal(current.failures, 0);
  for (const key of ["files", "titles", "observations"])
    assert.match(current[key], /^[a-f0-9]{64}$/);
  for (const key of [
    "passes",
    "pending",
    "checks",
    "files",
    "titles",
    "observations",
  ])
    assert.deepEqual(current[key], base[key], stage + " drift: " + key);
  if (stage === "adoption") {
    assert.ok(
      Number.isSafeInteger(current.nativeCalls) && current.nativeCalls > 0,
      "no native coverage",
    );
    assert.equal(current.rollback, "verified");
  } else assert.equal(current.nativeCalls, 0);
}

export function qualify(verify) {
  let adoption, rollback;
  try {
    adoption = verify("adoption");
  } finally {
    rollback = verify("rollback");
  }
  return { adoption, rollback };
}

export function continuity(recipe, blind, reviewed) {
  assert.deepEqual(blind.config.targets, []);
  assert.deepEqual(reviewed.config, {
    ...blind.config,
    targets: [recipe.target],
  });
  assert.deepEqual(blind.host, reviewed.host);
  assert.equal(blind.power, reviewed.power);
  const original = Object.fromEntries(
    Object.entries(reviewed.scan.sources).filter(
      ([file]) => !file.startsWith("generated/"),
    ),
  );
  assert.deepEqual(blind.scan.sources, original, "discovery source drift");
  return hash(original);
}
