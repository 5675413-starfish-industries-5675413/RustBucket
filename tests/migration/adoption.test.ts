import assert from "node:assert/strict";
import { request } from "node:http";
import {
  mkdtemp,
  writeFile,
  readFile,
  rm,
  access,
  symlink,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, before, after } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { adopt, type Event } from "../../scripts/migration/adoption.js";
import { assessProject } from "../../scripts/migration/assessment.js";
import {
  createHandoff,
  decisionTemplate,
  migrationStatus,
  verifyProject,
} from "../../scripts/migration/handoff.js";
import { runHttp } from "../../scripts/migration/http-runner.js";

const dir = await mkdtemp(join(tmpdir(), "g4-"));
const path = (name: string) => join(dir, name);
const save = (name: string, value: unknown) =>
  writeFile(path(name), JSON.stringify(value));
const server = `
const fs=require("node:fs"), http=require("node:http");
const owner=process.env.ROLE;
if(require.main===module){
 const has=name=>fs.existsSync(name);
 const append=text=>fs.appendFileSync("journal",text+"\\n");
 if(owner==="candidate"){
 if(has("mutate"))append("unexpected");
 if(has("fail"))process.exit(3);
 }
 if(owner==="original"&&has("rollback-error"))process.exit(4);
 const listener=http.createServer((q,r)=>{
 r.setHeader("content-type","application/json");
 r.setHeader("x-rustbucket-owner","spoof");
 if(q.url==="/ready")return r.end('{"ready":true}');
 let body="";
 q.on("data",b=>body+=b);
 q.on("end",()=>{
 append(owner+":"+body);
 if(q.url==="/drop")return r.destroy();
 if(q.url==="/crash")process.exit(1);
 if(q.url==="/error")r.statusCode=500;
 if(q.url==="/wait")return setTimeout(()=>r.end("{}"),400);
 if(q.url==="/timeout")return setTimeout(()=>r.end("{}"),3000);
 r.end(JSON.stringify({owner,path:q.url}));
 });
 });
 listener.listen(0,"127.0.0.1",()=>console.log(JSON.stringify({ready:true,port:listener.address().port})));
 process.on("SIGTERM",()=>listener.close(()=>{
 if(has("shutdown-mutation"))append("unexpected");
 process.exit(0);
 }));
}
`;
const target = (file: string) => ({
  command: ["{node}", "{project}/" + file],
  sources: [file],
});
const limits = { timeoutMs: 1800, maxBytes: 16384 };
const config = {
  schema: "rustbucket/migration-http-v1",
  project: ".",
  ...limits,
  original: {
    ...target("original.cjs"),
    cwd: "state",
    env: { ROLE: "original" },
  },
  candidate: {
    ...target("candidate.cjs"),
    cwd: "state",
    env: { ROLE: "candidate" },
  },
  inspector: target("inspect.cjs"),
  prepare: null,
  readiness: {
    match: { ready: true },
    portKey: "port",
    probe: {
      method: "GET",
      path: "/ready",
      headers: {},
      bodyBase64: "",
      expect: { status: 200, headers: {}, body: { json: { ready: true } } },
    },
  },
  obligations: ["journal"],
  scenarios: [
    {
      id: "journal",
      covers: ["journal"],
      files: {},
      steps: [
        { kind: "start" },
        { kind: "stop", signal: "SIGTERM", expect: { code: 0, signal: null } },
        { kind: "inspect", expect: { journal: "" } },
      ],
    },
  ],
};
before(async () => {
  for (const file of ["original.cjs", "candidate.cjs"])
    await writeFile(path(file), server);
  await writeFile(
    path("inspect.cjs"),
    `const fs=require("node:fs");if(fs.existsSync("bad-inspector"))process.exit(4);console.log(JSON.stringify({journal:fs.existsSync("journal")?fs.readFileSync("journal","utf8"):""}));`,
  );
  await save("verify.json", config);
  const checks = ["original", "replacement"].flatMap((stage) => {
    const file = stage === "original" ? "original.cjs" : "candidate.cjs";
    return ["build", "test"].map((kind) => ({
      stage,
      kind,
      id: stage + "-" + kind,
      sources: [file],
      command:
        kind === "build"
          ? ["{node}", "--check", "{project}/" + file]
          : ["{node}", "-e", "require('./" + file + "')"],
    }));
  });
  await save("assessment.json", {
    schema: "rustbucket/assessment-config-v1",
    project: ".",
    entries: ["original.cjs"],
    sources: ["original.cjs"],
    manifests: [],
    locks: [],
    checks,
    ...limits,
  });
  const assessment = await assessProject(
    path("assessment.json"),
    path("assessment"),
  );
  const d = decisionTemplate(assessment);
  d.boundary = "http";
  d.verification = "verify.json";
  d.rationale = "Synthetic journal and failure injection";
  for (const f of d.findings) {
    f.action = "acknowledge";
    f.reason = "Isolated fixture with explicit host IO and local socket";
  }
  await save("decisions.json", d);
  await createHandoff(
    path("assessment"),
    path("decisions.json"),
    path("handoff"),
  );
  await migrationStatus(path("handoff"), "-", "-", "-", "-", path("pending"));
  for (const stage of ["original", "replacement"] as const)
    assert.equal(
      (await verifyProject(path("handoff"), stage, path(stage))).status,
      "passed",
    );
  await runHttp("record", path("verify.json"), path("baseline"));
  await runHttp(
    "check",
    path("verify.json"),
    path("candidate"),
    path("baseline"),
  );
  const s = await migrationStatus(
    path("handoff"),
    path("original"),
    path("replacement"),
    path("baseline"),
    path("candidate"),
    path("checked"),
  );
  assert.equal(s.status, "checked", s.problems.join());
});
after(() => rm(dir, { recursive: true, force: true }));
type App = Awaited<ReturnType<typeof adopt>>;
const open = (name: string, events: Event[] = []) =>
  adopt(name, path("checked"), path(name), (e) => events.push(e));
const post = (a: App, url = "/write", body = "one") =>
  fetch("http://127.0.0.1:" + a.port + url, {
    method: "POST",
    body,
    headers: { "x-rustbucket-owner": "candidate" },
    signal: AbortSignal.timeout(6000),
  });
const journal = (name: string) => readFile(path(name + "/journal"), "utf8");
async function until(ready: () => boolean) {
  const deadline = performance.now() + 5000;
  while (!ready()) {
    assert.ok(performance.now() < deadline, "condition deadline");
    await delay(10);
  }
}
test("G4 pending evidence cannot open an owner", async () => {
  await assert.rejects(
    adopt("pending", path("pending"), path("none"), () => {}),
    /checked/,
  );
  await assert.rejects(access(path("none")));
});
test("G4 candidate env must match the audited launch even when command hashes match", async () => {
  await save("verify.json", {
    ...config,
    candidate: { ...config.candidate, env: { ROLE: "other" } },
  });
  try {
    await assert.rejects(open("changed"), /configuration changed/);
  } finally {
    await save("verify.json", config);
  }
});
test("G4 explicit opt-in is per component, excludes a second owner and resets on restart", async () => {
  const a = await open("alpha");
  try {
    await symlink(path("alpha"), path("alias"));
    await assert.rejects(open("alias"), /EEXIST/);
    const b = await open("beta");
    try {
      assert.equal(
        (await post(a)).headers.get("x-rustbucket-owner"),
        "original",
      );
      await a.select("candidate");
      assert.equal(
        (await post(a)).headers.get("x-rustbucket-owner"),
        "candidate",
      );
      assert.equal(
        (await post(b)).headers.get("x-rustbucket-owner"),
        "original",
      );
    } finally {
      await b.close();
    }
  } finally {
    await a.close();
  }
  const c = await open("alpha");
  try {
    assert.equal(c.status().owner, "original");
    assert.equal(await journal("alpha"), "original:one\ncandidate:one\n");
  } finally {
    await c.close();
  }
});
test("G4 stale evidence leaves original serving with explicit fallback", async () => {
  const events: Event[] = [];
  const a = await open("stale", events);
  await writeFile(path("candidate.cjs"), server + "\n");
  try {
    assert.equal((await a.select("candidate")).fallback, true);
    const r = await post(a);
    assert.equal(r.headers.get("x-rustbucket-fallback"), "true");
    assert.equal(r.headers.get("x-rustbucket-owner"), "original");
    assert.ok(events.some((e) => e.reason === "gate-rejected"));
  } finally {
    await writeFile(path("candidate.cjs"), server);
    await a.close();
  }
});
test("G4 failed startup falls back before dispatch only when journal matches", async () => {
  const events: Event[] = [];
  const a = await open("safe", events);
  try {
    await writeFile(path("safe/fail"), "");
    const s = await a.select("candidate");
    assert.equal(s.owner, "original");
    assert.equal(s.fallback, true);
    assert.ok(events.some((e) => e.reason === "candidate-startup"));
    assert.equal((await post(a)).headers.get("x-rustbucket-fallback"), "true");
    assert.equal(await journal("safe"), "original:one\n");
  } finally {
    await a.close();
  }
});
for (const fault of [
  "mutate",
  "bad-inspector",
  "rollback-error",
  "shutdown-mutation",
]) {
  test(
    "G4 blocks admission and retains ownership lock on " + fault,
    async () => {
      const a = await open(fault);
      try {
        if (fault === "rollback-error") await a.select("candidate");
        await writeFile(path(fault + "/" + fault), "");
        await assert.rejects(
          a.select(fault === "rollback-error" ? "original" : "candidate"),
        );
        assert.equal(a.status().blocked, true);
        assert.equal((await post(a)).status, 503);
      } finally {
        await assert.rejects(a.close());
      }
      await access(path(fault + "/.rustbucket-owner"));
    },
  );
}
test("G4 drains a write and rejects concurrent switches and traffic while rolling back", async () => {
  const events: Event[] = [];
  const a = await open("drain", events);
  try {
    await a.select("candidate");
    const slow = post(a, "/wait");
    await until(() => events.some((e) => e.event === "dispatch"));
    const switching = a.select("original");
    await assert.rejects(a.select("candidate"), /switching/);
    assert.equal((await post(a)).status, 503);
    assert.equal((await slow).status, 200);
    assert.equal((await switching).owner, "original");
    assert.equal((await post(a)).status, 200);
    assert.equal(await journal("drain"), "candidate:one\noriginal:one\n");
  } finally {
    await a.close();
  }
});
for (const failure of ["drop", "error", "timeout"]) {
  test("G4 no replay after persisted write and " + failure, async () => {
    const events: Event[] = [];
    const a = await open(failure, events);
    try {
      await a.select("candidate");
      const r = await post(a, "/" + failure);
      assert.equal(r.status, failure === "error" ? 500 : 502);
      if (failure !== "error")
        assert.deepEqual(await r.json(), { error: "outcome_unknown" });
      assert.equal(events.filter((e) => e.event === "dispatch").length, 1);
      await a.select("original");
      assert.equal(await journal(failure), "candidate:one\n");
    } finally {
      await a.close();
    }
  });
}
test("G4 owner crash blocks subsequent traffic without replay", async () => {
  const a = await open("crash");
  try {
    await a.select("candidate");
    assert.equal((await post(a, "/crash")).status, 502);
    await until(() => a.status().blocked);
    assert.equal((await post(a)).status, 503);
    assert.equal(await journal("crash"), "candidate:one\n");
  } finally {
    await assert.rejects(a.close());
  }
});
test("G4 request bounds and routing metadata exclude body and query", async () => {
  const events: Event[] = [];
  const a = await open("limits", events);
  try {
    assert.equal((await post(a, "/large", "x".repeat(16385))).status, 413);
    const r = await post(a, "/write?token=private", "secret");
    assert.equal((await r.json()).path, "/write?token=private");
    assert.doesNotMatch(JSON.stringify(events), /private|secret/);
    assert.equal(await journal("limits"), "original:secret\n");
  } finally {
    await a.close();
  }
});
test("G4 eight partial requests exhaust admission without dispatch or queueing", async () => {
  const events: Event[] = [];
  const a = await open("capacity", events);
  const clients = Array.from({ length: 8 }, () => {
    const client = request({
      host: "127.0.0.1",
      port: a.port,
      method: "POST",
      agent: false,
      headers: { "content-length": "100" },
    });
    client.on("error", () => {});
    client.write("part");
    return client;
  });
  try {
    await until(() => a.status().active === 8);
    assert.equal((await post(a)).status, 503);
    assert.ok(!events.some((e) => e.event === "dispatch"));
  } finally {
    for (const c of clients) c.destroy();
    await a.close();
  }
});
test("G4 rollback can use the pinned original even after candidate files drift", async () => {
  const a = await open("rollback");
  try {
    await a.select("candidate");
    assert.equal((await post(a)).status, 200);
    await writeFile(path("candidate.cjs"), server + "\n");
    assert.equal((await a.select("original")).owner, "original");
    assert.equal((await post(a)).status, 200);
    assert.equal(await journal("rollback"), "candidate:one\noriginal:one\n");
  } finally {
    await writeFile(path("candidate.cjs"), server);
    await a.close();
  }
});
