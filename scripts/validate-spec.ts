import SwaggerParser from "@apidevtools/swagger-parser";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
const api = await SwaggerParser.validate("spec/openapi.yaml");
assert.ok("openapi" in api);
assert.equal(api.openapi, "3.1.0");
assert.deepEqual(Object.keys(api.paths!).sort(), ["/health", "/v1/logs"]);
const hashes = JSON.parse(readFileSync("spec/hashes.json", "utf8")) as Record<
  string,
  string
>;
for (const [path, hash] of Object.entries(hashes))
  assert.equal(
    createHash("sha256").update(readFileSync(path)).digest("hex"),
    hash,
    `Contract hash mismatch: ${path}`,
  );
console.log(
  `OpenAPI 3.1 valid; ${Object.keys(hashes).length} contract hashes verified.`,
);
