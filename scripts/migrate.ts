import { audit, run } from "./migration/runner.js";

try {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === "audit" && args.length === 1) {
    const report = await audit(args[0]!);
    console.log(
      JSON.stringify({
        status: "verified",
        mode: report.mode,
        observations: report.observations.length,
      }),
    );
  } else if (
    (mode === "record" && args.length === 2) ||
    (mode === "check" && args.length === 3)
  ) {
    const report = await run(
      mode,
      args[0]!,
      args.at(-1)!,
      mode === "check" ? args[1] : undefined,
    );
    console.log(
      JSON.stringify({
        status: report.status,
        observations: report.observations.length,
        problems: report.problems,
      }),
    );
    if (report.status !== "passed") process.exitCode = 1;
  } else
    throw new Error(
      "Usage: migrate record CONFIG NEW_BASELINE_DIR | check CONFIG BASELINE_DIR NEW_RUN_DIR | audit RUN_DIR",
    );
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
