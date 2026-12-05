import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export const fileHash = async (path: string) => hash(await readFile(path));
export const git = async (...args: string[]) =>
  (await promisify(execFile)("git", args)).stdout.trim();
export async function evidenceDirectory(kind: string, id?: string) {
  const name = id ?? `${kind}-${Date.now()}-${randomUUID()}`;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/.test(name))
    throw new Error("Invalid evidence ID");
  await mkdir("work/verification", { recursive: true });
  const directory = resolve("work/verification", name);
  await mkdir(directory); // Never overwrite or reuse a previous run.
  return directory;
}
export async function save(path: string, value: unknown) {
  await writeFile(path + ".tmp", JSON.stringify(value, null, 2) + "\n");
  await rename(path + ".tmp", path);
}
export async function provenance() {
  const paths = [
    "spec/behavior.md",
    "spec/error-catalog.json",
    "spec/hashes.json",
    "storage/schema.sql",
  ];
  for (const dir of ["tests/verification", "dist/tests/verification"]) {
    for (const name of (await readdir(dir)).sort()) paths.push(join(dir, name));
  }
  paths.push(
    ...(await git("ls-files", "services/rust/src", "services/typescript/src"))
      .split("\n")
      .filter(Boolean),
  );
  const hashes: Record<string, string> = {};
  for (const path of paths) hashes[path] = await fileHash(path);
  return {
    revision: await git("rev-parse", "HEAD"),
    dirty: Boolean(await git("status", "--porcelain")),
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    hashes,
  };
}
export function errorText(error: unknown) {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}
