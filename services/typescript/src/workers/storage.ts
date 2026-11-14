import Database from "better-sqlite3";
import { accessSync, constants, existsSync } from "node:fs";
export function openStorage(path: string, schema: string, reader: boolean) {
  if (!reader && existsSync(path)) accessSync(path, constants.W_OK);
  const db = new Database(path, { readonly: reader, fileMustExist: reader });
  try {
    if (!reader) {
      const count = (
        db
          .prepare(
            "SELECT count(*) n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'",
          )
          .get() as { n: number }
      ).n;
      const version = db.pragma("user_version", { simple: true });
      if (count === 0 && version === 0) {
        db.pragma("page_size=4096");
        db.pragma("journal_mode=WAL");
        db.exec("BEGIN IMMEDIATE");
        try {
          db.exec(schema);
          db.exec("COMMIT");
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      }
    }
    if (
      db.pragma("user_version", { simple: true }) !== 1 ||
      db.pragma("page_size", { simple: true }) !== 4096
    )
      throw new Error("Incompatible database");
    const normalize = (s: string) =>
      s
        .replace(/IF NOT EXISTS\s+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/;$/, "");
    const expected = schema
      .split(";")
      .map((s) => s.trim())
      .filter((s) => /^CREATE /i.test(s))
      .map(normalize)
      .sort();
    const actual = (
      db
        .prepare(
          "SELECT sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND type IN ('table','index','trigger','view')",
        )
        .all() as { sql: string }[]
    )
      .map((x) => normalize(x.sql))
      .sort();
    if (JSON.stringify(actual) !== JSON.stringify(expected))
      throw new Error("Incompatible schema");
    for (const setting of [
      "journal_mode=WAL",
      "synchronous=FULL",
      "busy_timeout=5000",
      "cache_size=-2048",
      "wal_autocheckpoint=1000",
    ])
      db.pragma(setting);
    if (reader) db.pragma("query_only=ON");
    else db.exec("BEGIN IMMEDIATE; ROLLBACK;");
    const settings: Record<string, unknown> = {};
    for (const [key, value] of Object.entries({
      journal_mode: "wal",
      synchronous: 2,
      busy_timeout: 5000,
      cache_size: -2048,
      wal_autocheckpoint: 1000,
      page_size: 4096,
      user_version: 1,
      ...(reader ? { query_only: 1 } : {}),
    })) {
      settings[key] = db.pragma(key, { simple: true });
      if (settings[key] !== value) throw new Error("SQLite setting mismatch");
    }
    const metadata = {
      version: (db.prepare("SELECT sqlite_version() v").get() as { v: string })
        .v,
      compileOptions: db.pragma("compile_options"),
      settings,
    };
    return { db, metadata };
  } catch (e) {
    db.close();
    throw e;
  }
}
