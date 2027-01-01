import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { writeFileSync, readFileSync } from "node:fs";
const root = resolve(process.argv[2]);
const cwd = join(root, "app");
const config = JSON.parse(readFileSync(join(cwd, "package.json"))).build;
config.mac.notarize = false;
config.mac.identity = "-";
// The addon already carries the signature included in the embedded receipt.
config.mac.signIgnore = ["/rustbucket/native[.]node$"];
config.mac.appId = "local.rustbucket.intervaltest";
config.mac.fileAssociations = [];
config.electronDist = join(cwd, "node_modules/electron/dist");
config.npmRebuild = false;
const missing = process.argv[3] === "absent";
if (missing)
  config.mac.extraResources[0].filter = ["**/*", "!rustbucket/native.node"];
config.directories.output = join(root, missing ? "absent" : "package");
writeFileSync(
  join(cwd, "rustbucket-builder.json"),
  JSON.stringify(config, null, 2),
);
execFileSync(
  process.execPath,
  [
    "node_modules/electron-builder/cli.js",
    "--mac",
    "--dir",
    "--arm64",
    "--config",
    "rustbucket-builder.json",
    "--publish",
    "never",
  ],
  {
    cwd,
    env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: "false" },
    stdio: "inherit",
    timeout: 300000,
  },
);
