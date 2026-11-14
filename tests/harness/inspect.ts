import { execFile } from "node:child_process";
import { promisify } from "node:util";
export interface Inspection {
  rows: {
    id: string;
    timestamp_ms: number;
    service: string;
    level: string;
    message: string;
  }[];
  integrity: string;
  user_version: number;
  page_size: number;
  journal_mode: string;
  indexes: string[];
  sqlite_version: string;
  compile_options: string[];
}
export async function inspect(db: string): Promise<Inspection> {
  const result = await promisify(execFile)(
    "python3",
    ["scripts/inspect-db.py", db],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  return JSON.parse(result.stdout) as Inspection;
}
