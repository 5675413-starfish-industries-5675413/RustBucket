import { fail } from "./errors.js";
export interface LogEvent {
  id: string;
  timestamp_ms: number;
  service: string;
  level: string;
  message: string;
}
export interface Query {
  service?: string;
  level?: string;
  from?: number;
  to?: number;
  limit: number;
}
const exact = (pattern: RegExp, text: string) => {
  const match = pattern.exec(text);
  return match !== null && match[0].length === text.length;
};
const idOk = (s: string) =>
  s.length <= 128 && exact(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/, s);
const serviceOk = (s: string) => exact(/^[a-z][a-z0-9_-]{0,63}$/, s);
const levelOk = (s: string) => ["debug", "info", "warn", "error"].includes(s);
export function timestamp(value: string): number | undefined {
  const m =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/.exec(
      value,
    );
  if (!m || m[0].length !== value.length) return;
  const [y, mo, d, h, mi, s] = m.slice(1, 7).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  if (
    y < 1970 ||
    y > 9999 ||
    mo < 1 ||
    mo > 12 ||
    d < 1 ||
    h > 23 ||
    mi > 59 ||
    s > 59
  )
    return;
  const millis = Number((m[7] ?? "").padEnd(3, "0"));
  const epoch = Date.UTC(y, mo - 1, d, h, mi, s, millis);
  const date = new Date(epoch);
  if (
    date.getUTCFullYear() !== y ||
    date.getUTCMonth() !== mo - 1 ||
    date.getUTCDate() !== d
  )
    return;
  return epoch;
}
function validUnicode(s: string) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const n = s.charCodeAt(++i);
      if (!(n >= 0xdc00 && n <= 0xdfff)) return false;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;
  }
  return true;
}
export function decode(body: Buffer): unknown {
  let text: string, result: unknown;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      body,
    );
    result = JSON.parse(text);
  } catch {
    return fail("bad_request");
  }
  // Scan syntactically valid JSON iteratively. No recursion or last-key-wins acceptance.
  const stack: (Set<string> | null)[] = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "{") stack.push(new Set());
    else if (c === "[") stack.push(null);
    else if (c === "}" || c === "]") stack.pop();
    else if (c === '"') {
      const start = i++;
      for (; i < text.length; i++) {
        if (text[i] === "\\") {
          i++;
          continue;
        }
        if (text[i] === '"') break;
      }
      const value = JSON.parse(text.slice(start, i + 1)) as string;
      if (!validUnicode(value)) return fail("bad_request");
      let next = i + 1;
      while (/\s/.test(text[next] ?? "x")) next++;
      if (text[next] === ":") {
        const keys = stack.at(-1);
        if (!keys || keys.has(value)) return fail("bad_request");
        keys.add(value);
      }
    }
  }
  return result;
}
const object = (x: unknown): x is Record<string, unknown> =>
  typeof x === "object" && x !== null && !Array.isArray(x);
export function validateBatch(body: Buffer): LogEvent[] {
  const value = decode(body);
  if (
    !object(value) ||
    Object.keys(value).length !== 1 ||
    !Array.isArray(value.events) ||
    value.events.length < 1 ||
    value.events.length > 100
  )
    return fail("invalid_batch");
  return value.events.map((e: unknown) => {
    if (
      !object(e) ||
      Object.keys(e).length !== 5 ||
      !["id", "timestamp", "service", "level", "message"].every(
        (k) => typeof e[k] === "string",
      )
    )
      return fail("invalid_event");
    const v = e as Record<string, string>;
    const ms = timestamp(v.timestamp!);
    if (
      !idOk(v.id!) ||
      !serviceOk(v.service!) ||
      !levelOk(v.level!) ||
      ms === undefined ||
      Buffer.byteLength(v.message!) < 1 ||
      Buffer.byteLength(v.message!) > 2048
    )
      return fail("invalid_event");
    return {
      id: v.id!,
      timestamp_ms: ms,
      service: v.service!,
      level: v.level!,
      message: v.message!,
    };
  });
}
export function validateQuery(raw: string): Query {
  const query: Query = { limit: 100 };
  const seen = new Set<string>();
  if (!raw) return query;
  for (const pair of raw.split("&")) {
    const split = pair.indexOf("=");
    let key: string, value: string;
    try {
      key = decodeURIComponent(
        (split < 0 ? pair : pair.slice(0, split)).replace(/\+/g, " "),
      );
      value = decodeURIComponent(
        (split < 0 ? "" : pair.slice(split + 1)).replace(/\+/g, " "),
      );
    } catch {
      return fail("bad_request");
    }
    if (seen.has(key)) return fail("bad_request");
    seen.add(key);
    switch (key) {
      case "service":
        if (!serviceOk(value)) return fail("bad_request");
        query.service = value;
        break;
      case "level":
        if (!levelOk(value)) return fail("bad_request");
        query.level = value;
        break;
      case "from":
      case "to": {
        const ms = timestamp(value);
        if (ms === undefined) return fail("bad_request");
        query[key] = ms;
        break;
      }
      case "limit":
        if (!exact(/^[1-9][0-9]*$/, value) || Number(value) > 500)
          return fail("bad_request");
        query.limit = Number(value);
        break;
      default:
        return fail("bad_request");
    }
  }
  if (
    query.from !== undefined &&
    query.to !== undefined &&
    query.from >= query.to
  )
    return fail("bad_request");
  return query;
}
export function querySql(q: Query): {
  sql: string;
  params: (string | number)[];
} {
  const clauses: string[] = [],
    params: (string | number)[] = [];
  for (const [key, column, op] of [
    ["service", "service", "="],
    ["level", "level", "="],
    ["from", "timestamp_ms", ">="],
    ["to", "timestamp_ms", "<"],
  ] as const) {
    if (q[key] !== undefined) {
      clauses.push(`${column} ${op} ?`);
      params.push(q[key]!);
    }
  }
  params.push(q.limit);
  return {
    sql: `SELECT id,timestamp_ms,service,level,message FROM logs${clauses.length ? " WHERE " + clauses.join(" AND ") : ""} ORDER BY timestamp_ms DESC,id COLLATE BINARY DESC LIMIT ?`,
    params,
  };
}
