import { readFileSync } from "node:fs";

const expected = readFileSync(".node-version", "utf8").trim();
if (process.versions.node !== expected) {
  throw new Error(`Expected Node ${expected}; found ${process.versions.node}`);
}
console.log(`Verified Node ${expected} on ${process.platform}/${process.arch}`);
