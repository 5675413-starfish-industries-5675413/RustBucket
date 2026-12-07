// Process-lifecycle fixture only; no ingestion API or database implementation.
import { createServer } from "node:http";
import { createInterface } from "node:readline";
const server = createServer((_, res) => {
  res.setHeader("content-type", "application/json");
  res.end('{"status":"ok"}');
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string")
    console.log(JSON.stringify({ event: "ready", port: address.port }));
});
createInterface({ input: process.stdin }).once("line", (line) => {
  if (line !== "0" && line !== "7") throw new Error("Invalid exit command");
  process.exit(Number(line));
});
