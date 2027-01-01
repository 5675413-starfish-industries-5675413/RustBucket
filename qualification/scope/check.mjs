// Development-only differential oracle. Neither analyzer executes fixture code.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { parsers } from "prettier/plugins/typescript";
import { runtimeNames } from "../../dist/distribution/scope.js";

const cases = [
  [
    "js",
    'function local(){ const fetch=x=>x; const require=x=>x; return [@fetch("local"),@require("./local")]; } function remote(url){return @fetch(url)}',
    "LLG",
  ],
  ["ts", 'function f(fetch:Function){@fetch(1)} @fetch("a");', "LG"],
  ["ts", "{ @fetch(); function fetch(){} } @fetch()", "LG"],
  [
    "ts",
    'const f=()=>{ @require("x"); var require=(s:string)=>s }; @require("y");',
    "LG",
  ],
  ["js", "try {} catch(process){ @process.env } @process.env", "LG"],
  [
    "tsx",
    "function X({window}){ return <div>{@window.title}</div> } @window.title;",
    "LG",
  ],
  ["ts", 'type Worker = number; new @Worker("x");', "G"],
  ["ts", 'import type { fetch } from "./t"; @fetch("a");', "G"],
  ["ts", 'import { type URL } from "./t"; new @URL("x");', "G"],
  ["ts", 'import { fetch } from "./mock"; @fetch("a");', "L"],
  [
    "js",
    "// 💡\n{ const process={}; (()=>@process.env)(); } @process.env",
    "LG",
  ],
  [
    "ts",
    "for (const WebSocket of []) { new @WebSocket() } new @WebSocket()",
    "LG",
  ],
  ["ts", 'function load(a = @fetch("x")) {const fetch=()=>1; @fetch()}', "GL"],
  [
    "ts",
    'class Worker{}; new @Worker(); {const URL=class{}; new @URL("x")} new @URL("y");',
    "LLG",
  ],
  ["js", 'const {fetch, nested:[require]}=obj; @fetch(); @require("a")', "LL"],
  [
    "ts",
    "const log=(document:any)=>()=>@document.title; @document.title",
    "LG",
  ],
];
const root = mkdtempSync(join(tmpdir(), "rustbucket-scope-"));
let checked = 0;
try {
  for (const [i, [ext, marked, expected]] of cases.entries()) {
    const source = marked.replaceAll("@", "");
    const offsets = Array.from(
      marked.matchAll(/@/g),
      (match, k) => match.index - k,
    );
    const filepath = join(root, "case-" + i + "." + ext);
    writeFileSync(filepath, source);
    const out = execFileSync(process.argv[2], [filepath], {
      encoding: "utf8",
      timeout: 5000,
    });
    const oxc = new Map(
      out
        .trim()
        .split("\n")
        .map((s) => {
          const [offset, kind] = s.split(" ");
          return [Number(offset), kind];
        }),
    );
    const ast = await parsers.typescript.parse(source, { filepath });
    const resolve = runtimeNames(ast);
    const found = new Map();
    JSON.stringify(ast, (_key, node) => {
      if (node?.type === "Identifier")
        found.set(node.range[0], resolve(node) === null ? "local" : "global");
      return node;
    });
    assert.equal(offsets.length, expected.length);
    for (const [j, offset] of offsets.entries()) {
      const answer = expected[j] === "G" ? "global" : "local";
      assert.equal(
        oxc.get(Buffer.byteLength(source.slice(0, offset))),
        answer,
        "Oxc case " + i + " " + marked,
      );
      assert.equal(
        found.get(offset),
        answer,
        "scope-manager case " + i + " " + marked,
      );
      checked++;
    }
  }
  console.log(
    JSON.stringify({
      files: cases.length,
      references: checked,
      oxc: "0.165.1",
      status: "passed",
    }),
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
