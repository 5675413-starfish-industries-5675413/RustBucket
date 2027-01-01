// Jest runs the application in a separate context. Share only the installed hooks.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const models = JSON.parse(
  readFileSync(join(process.env.RB_SQL_BUNDLE, "candidate.json")),
).models;
module.exports = models.map(({ key }) => [key, globalThis[Symbol.for(key)]]);
