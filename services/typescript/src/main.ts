import { start } from "./app.js";
try {
  await start();
} catch {
  console.error(JSON.stringify({ event: "startup_failed" }));
  process.exitCode = 1;
}
