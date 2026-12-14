import { readFileSync } from "node:fs";
process.stdout.write(readFileSync("db.json"));
