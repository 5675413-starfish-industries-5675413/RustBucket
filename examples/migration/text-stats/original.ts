// Standalone example; no RustBucket service or verification imports.
import { readFileSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args.length !== 1 || !["stats", "write", "read"].includes(args[0]!)) {
  process.stderr.write("usage: text-stats stats|write|read\n");
  process.exit(64);
}
try {
  const bytes = readFileSync(args[0] === "read" ? "state.txt" : 0);
  if (args[0] === "write") writeFileSync("state.txt", bytes);
  let lines = 0,
    words = 0,
    inside = false;
  for (const b of bytes) {
    if (b === 10) lines++;
    const space = b === 32 || (b >= 9 && b <= 13);
    if (!space && !inside) words++;
    inside = !space;
  }
  process.stdout.write(`${bytes.length} ${lines} ${words}\n`);
} catch {
  process.stderr.write("io-error\n");
  process.exitCode = 2;
}
