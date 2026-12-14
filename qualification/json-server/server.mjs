import { Low } from "lowdb";
import { JSONFile } from "lowdb/node";
import { NormalizedAdapter } from "../lib/adapters/normalized-adapter.js";
import { createApp } from "../lib/app.js";
import assert from "node:assert/strict";
import { matchesWhere } from "../lib/matches-where.js";

const native =
  process.argv[2] === "native" ? await import("./matcher.mjs") : null;
if (native) assert.equal(matchesWhere, native.matchesWhere);
const db = new Low(new NormalizedAdapter(new JSONFile(process.argv[3])), {});
await db.read();
const server = createApp(db).listen(
  0,
  () => {
    console.log(JSON.stringify({ ready: true, port: server.address().port }));
  },
  "127.0.0.1",
);
process.on("SIGTERM", () =>
  server.close(() => {
    // Readiness exercises the actual production filter through the service.
    if (native)
      assert.ok(native.count() > 0, "Native matcher was not exercised");
    process.exitCode = 0;
  }),
);
