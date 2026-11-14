// Lifecycle stub only. It deliberately implements no ingestion API or database.
import { createServer } from "node:http";
const mode = process.argv[2];
if (mode === "exit") process.exit(7);
const server = createServer((_, res) => {
  res.setHeader("content-type", "application/json");
  res.end('{"status":"ok"}');
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (mode !== "hang" && address && typeof address !== "string")
    console.log(JSON.stringify({ event: "ready", port: address.port }));
});
process.on("SIGTERM", () => {
  if (mode !== "ignore-term") server.close(() => process.exit(0));
});
