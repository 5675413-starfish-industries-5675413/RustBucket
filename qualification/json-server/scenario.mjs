import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { adopt } from "../../dist/scripts/migration/adoption.js";
const a = { id: "1", title: "Café", views: 10, author: { name: "Sam" } };
const b = { id: "2", title: "Rust", views: 20, author: { name: "Kim" } };
const c = { id: "3", title: "Notes", views: 2, author: { name: "Pat" } };
const initial = { posts: [a, b, c] };
const persisted = (posts) => ({
  posts,
  $schema: "./node_modules/json-server/schema.json",
});
const where = (q) => "/posts?_where=" + encodeURIComponent(JSON.stringify(q));
const query = where({
  or: [{ author: { name: { eq: "Sam" } } }, { views: { gte: 20 } }],
  title: { ne: "Notes" },
});
function request(path, json, body, status = 200) {
  return {
    method: body ? "PATCH" : "GET",
    path,
    headers: body ? { "content-type": "application/json" } : {},
    bodyBase64: body
      ? Buffer.from(JSON.stringify(body)).toString("base64")
      : "",
    expect: { status, headers: { "content-type": "$json" }, body: { json } },
  };
}
export function contract(original, candidate) {
  const target = (native, sources) => ({
    command: [
      "{node}",
      ...(native ? ["--import", "{project}/bridge/enable.mjs"] : []),
      "{project}/bridge/server.mjs",
      native ? "native" : "typescript",
      "{state}/db.json",
    ],
    sources,
    cwd: "project",
    env: { NODE_ENV: "production" },
  });
  const changed = { ...a, views: 42 };
  const stop = {
    kind: "stop",
    signal: "SIGTERM",
    expect: { code: 0, signal: null },
  };
  const inspect = { kind: "inspect", expect: persisted([changed, b, c]) };
  const obligations = [
    "nested-or",
    "text",
    "membership",
    "range",
    "order",
    "bad-query",
    "update",
    "restart",
  ];
  const send = (...args) => ({ kind: "request", ...request(...args) });
  return {
    schema: "rustbucket/migration-http-v1",
    project: ".",
    original: target(false, original),
    candidate: target(true, candidate),
    inspector: {
      command: ["{node}", "{project}/bridge/inspect.mjs"],
      sources: ["bridge/inspect.mjs"],
    },
    prepare: null,
    readiness: {
      match: { ready: true },
      portKey: "port",
      probe: request("/posts?title:eq=absent", []),
    },
    timeoutMs: 8000,
    maxBytes: 1048576,
    obligations,
    scenarios: [
      {
        id: "filter",
        covers: obligations,
        files: { "db.json": JSON.stringify(initial) },
        steps: [
          { kind: "start" },
          send(query, [a, b]),
          send("/posts?title:contains=CAF%C3%89", [a]),
          send("/posts?views:in=2,10&_sort=-views", [a, c]),
          send("/posts?views:gt=2&views:lte=10", [a]),
          send("/posts?_where=broken&title:eq=Rust", [b]),
          send(where({ or: [] }), []),
          send("/posts/1", changed, { views: 42 }),
          stop,
          inspect,
          { kind: "start" },
          send("/posts?views:gt=30", [changed]),
          stop,
          inspect,
        ],
      },
    ],
  };
}
export async function exercise(root, gate, addon) {
  const state = join(root, "live");
  mkdirSync(state);
  const db = join(state, "db.json");
  writeFileSync(db, JSON.stringify(initial));
  const events = [];
  const component = await adopt("posts", gate, state, (e) => events.push(e));
  async function send(owner, path, expected, body, fallback = false) {
    const r = await fetch("http://127.0.0.1:" + component.port + path, {
      method: body ? "PATCH" : "GET",
      headers: { "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
    });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("x-rustbucket-owner"), owner);
    assert.equal(r.headers.get("x-rustbucket-fallback"), String(fallback));
    assert.deepEqual(await r.json(), expected);
  }
  const first = { ...a, views: 31 },
    second = { ...b, views: 32 },
    third = { ...c, views: 33 };
  try {
    await send("original", "/posts/1", first, { views: 31 });
    // A missing native artifact must not move ownership or replay the write.
    renameSync(addon, addon + ".held");
    try {
      assert.equal((await component.select("candidate")).fallback, true);
      await send("original", "/posts?views:gt=30", [first], null, true);
    } finally {
      renameSync(addon + ".held", addon);
    }
    assert.equal((await component.select("candidate")).owner, "candidate");
    await send("candidate", query, [first, b]);
    await send("candidate", "/posts/2", second, { views: 32 });
    assert.equal((await component.select("original")).owner, "original");
    await send("original", "/posts?views:gt=30", [first, second]);
    await send("original", "/posts/3", third, { views: 33 });
  } finally {
    try {
      await component.close();
    } finally {
      writeFileSync(join(root, "events.json"), JSON.stringify(events, null, 2));
    }
  }
  assert.deepEqual(
    JSON.parse(readFileSync(db)),
    persisted([first, second, third]),
  );
  assert.deepEqual(
    events.filter((e) => e.event === "dispatch").map((e) => e.owner),
    ["original", "original", "candidate", "candidate", "original", "original"],
  );
  assert.deepEqual(
    events.filter((e) => e.event === "response").map((e) => e.id),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    events.filter((e) => e.event === "fallback").map((e) => e.reason),
    ["gate-rejected"],
  );
  return {
    requests: 6,
    patches: 3,
    rows: 3,
    failedEnable: "gate-rejected",
    rollback: "passed",
    digest: events.at(-1).hash,
  };
}
