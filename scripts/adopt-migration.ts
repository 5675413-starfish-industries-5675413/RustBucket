import { createInterface } from "node:readline";
import { adopt } from "./migration/adoption.js";

const [name, status, state, ...extra] = process.argv.slice(2);
if (!name || !status || !state || extra.length)
  throw new Error("Usage: adopt-migration COMPONENT HTTP_STATUS STATE_DIR");
const print = (record: unknown) => console.log(JSON.stringify(record));
const input = createInterface({ input: process.stdin, terminal: false });
const commands = input[Symbol.asyncIterator]();
try {
  const app = await adopt(name, status, state, print);
  const interrupt = () => input.close();
  process.on("SIGTERM", interrupt);
  process.on("SIGINT", interrupt);
  try {
    for await (const line of commands) {
      const op = line.trim();
      if (op === "quit") break;
      if (op === "status") print({ event: "status", ...app.status() });
      else if (op === "enable" || op === "disable") {
        const s = await app.select(op === "enable" ? "candidate" : "original");
        print({ event: "status", ...s });
      } else
        print({
          event: "invalid-command",
          commands: ["status", "enable", "disable", "quit"],
        });
    }
  } finally {
    await app.close();
  }
} finally {
  input.close();
}
