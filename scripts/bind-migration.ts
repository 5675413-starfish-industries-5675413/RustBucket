import { binding, describe } from "../distribution/bind.js";
import { resolve } from "node:path";
const native = () =>
  import(new URL("../../distribution/native.mjs", import.meta.url).href);
try {
  const [mode, spec, component, out, destination] = process.argv.slice(2);
  if (mode === "describe" && spec && process.argv.length === 4)
    console.log(JSON.stringify(await describe(spec), null, 2));
  else if (
    mode === "verify" &&
    spec &&
    component &&
    process.argv.length === 5
  ) {
    const { verifyRelease } = await native();
    console.log(JSON.stringify(verifyRelease(resolve(spec), component)));
  } else if (
    mode === "pack" &&
    process.argv.length === 7 &&
    spec &&
    component &&
    out &&
    destination
  ) {
    const checked = await binding("check", spec, component, resolve(out));
    const { packNative } = await native();
    console.log(
      JSON.stringify(packNative(checked, resolve(out), resolve(destination))),
    );
  } else if (
    process.argv.length === 6 &&
    (mode === "generate" || mode === "check") &&
    spec &&
    component &&
    out
  )
    console.log(
      JSON.stringify(await binding(mode, spec, component, resolve(out))),
    );
  else
    throw new Error(
      "Usage: rustbucket-bind describe CONTRACT.ts | generate|check CONTRACT.ts COMPONENT.rs DIRECTORY | pack CONTRACT.ts COMPONENT.rs DIRECTORY NEW_DIRECTORY | verify DIRECTORY RELEASE_SHA256",
    );
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
