import { analyze } from "@typescript-eslint/scope-manager";
import assert from "node:assert/strict";
import { parsers } from "prettier/plugins/typescript";
import { hash } from "../decision/protocol.mjs";
import { readFileSync } from "node:fs";
import { reference } from "./kernels.mjs";
const parse = (s) => parsers.typescript.parse(s, { filepath: "algorithm.ts" });
const identifier = (n) => n?.type === "Identifier";
const direct = (n) =>
  n.type === "ExportNamedDeclaration" &&
  n.declaration?.type === "FunctionDeclaration";
const access = (key) =>
  "(globalThis.Reflect.get(globalThis, globalThis.Symbol.for(" +
  JSON.stringify(key) +
  "))";
// Exact structural grammar for the two-row recurrence and its grouping caller.
// Variable names can change, operations and control flow cannot.
const grammar = `
export function metric(left:string,right:string):number {
 if (left.length<right.length) return metric(right,left);
 let previous=Array.from({length:right.length+1},(_,i)=>i);
 let current=Array.from({length:right.length+1},()=>0);
 for(let i=0;i<left.length;i++){
 current[0]=i+1;
 for(let j=0;j<left.length;j++){
 const del=previous[j+1]+1;
 const ins=current[j]+1;
 let sub:number;
 if(left[i]===right[j]){sub=previous[j];}
 else if(left[i]?.toUpperCase()===right[j]?.toUpperCase()){sub=previous[j]+1;}
 else{sub=previous[j]+3;}
 current[j+1]=Math.min(del,ins,sub);
 }
 [previous,current]=[current,previous];
 }
 return previous[right.length];
}
export function rank(items:Iterable<string>,query:string){
 const groups=new DefaultMap<number,string[]>(()=>[]);
 let best=Infinity;
 for(const item of items){
 const score=metric(query,item);
 best=Math.min(best,score);
 groups.get(score).push(item);
 }
 return groups.get(best).concat(groups.get(best+1),groups.get(best+2));
}`;
const roles = new Set(
  "metric left right previous current _ n i j del ins sub rank items query groups best item score".split(
    " ",
  ),
);
function same(a, b, names) {
  if (identifier(a) && roles.has(a.name)) {
    assert.ok(identifier(b) && /^[a-zA-Z_$][\w$]*$/.test(b.name));
    if (!names.has(a.name)) {
      assert.ok(
        ![
          ...names.values(),
          "Math",
          "Array",
          "Infinity",
          "DefaultMap",
          "globalThis",
          "__rbPair",
        ].includes(b.name),
      );
      names.set(a.name, b.name);
    }
    assert.equal(names.get(a.name), b.name);
    return;
  }
  if (!a || typeof a !== "object") {
    assert.equal(a, b);
    return;
  }
  assert.ok(b && typeof b === "object");
  const keys = (x) =>
    Object.keys(x)
      .filter(
        (k) =>
          ![
            "range",
            "loc",
            "__contentEnd",
            "raw",
            "comments",
            "tokens",
          ].includes(k),
      )
      .sort();
  assert.deepEqual(keys(a), keys(b));
  for (const k of keys(a)) same(a[k], b[k], names);
}
function distance(fn, exports, pattern) {
  const inner = fn.body.body[3]?.body?.body[1];
  const branch = inner?.body?.body[3]?.alternate;
  const penalty = branch?.consequent?.body[0]?.expression?.right?.right?.value;
  const mismatch = branch?.alternate?.body[0]?.expression?.right?.right?.value;
  for (const n of [penalty, mismatch])
    assert.ok(
      Number.isInteger(n) && n >= 0 && n <= 8,
      "unsupported distance costs",
    );
  const template = pattern.body[0].declaration;
  const loop = template.body.body[3].body.body[1];
  const cond = loop.body.body[3].alternate;
  cond.consequent.body[0].expression.right.right.value = penalty;
  cond.alternate.body[0].expression.right.right.value = mismatch;
  if (inner.test.right.object.name === fn.params[1].name)
    loop.test.right.object.name = "right";
  const names = new Map();
  same(template, fn, names);
  const matches = [];
  for (const caller of exports) {
    if (caller === fn) continue;
    const bindings = new Map(names);
    try {
      same(pattern.body[1].declaration, caller, bindings);
    } catch {
      continue;
    }
    matches.push({ caller, bindings });
  }
  assert.equal(matches.length, 1, "require one supported grouping loop");
  const { caller, bindings } = matches[0],
    name = fn.id.name;
  const key =
    "rustbucket.distance." + hash([name, caller.id.name, penalty, mismatch]);
  const target = caller.body.body[2],
    statement = target.body.body[0];
  const [values, query, value, score] = ["items", "query", "item", "score"].map(
    (r) => bindings.get(r),
  );
  const route =
    access(key) +
    " as ((v: Iterable<string>, q: string) => Iterable<string | [string,number]>) | undefined)";
  const insert =
    "for (const __rbPair of (" +
    route +
    "?.(" +
    values +
    "," +
    query +
    ") ?? " +
    values +
    ")) {\n        const " +
    value +
    " = typeof __rbPair === 'string' ? __rbPair : __rbPair[0]; const " +
    score +
    " = typeof __rbPair === 'string' ? " +
    name +
    "(" +
    query +
    "," +
    value +
    ") : __rbPair[1];";
  return {
    name,
    kind: "distance",
    key,
    penalty,
    mismatch,
    caller: caller.id.name,
    offset: target.range[0],
    end: statement.range[1],
    insert,
    width: 64,
    threshold: 65536,
  };
}
function arithmetic(n, arg, budget) {
  assert.ok(--budget.nodes >= 0, "expression too complex");
  if (identifier(n) && n.name === arg) return "x";
  if (
    n.type === "Literal" &&
    typeof n.value === "number" &&
    Number.isSafeInteger(n.value) &&
    n.value >= 0 &&
    n.value <= 1000
  )
    return n.value;
  if (n.type === "UnaryExpression" && n.operator === "-")
    return ["neg", arithmetic(n.argument, arg, budget)];
  if (n.type === "BinaryExpression" && ["+", "-", "*"].includes(n.operator))
    return [
      n.operator,
      arithmetic(n.left, arg, budget),
      arithmetic(n.right, arg, budget),
    ];
  if (
    n.type === "CallExpression" &&
    !n.optional &&
    n.callee.type === "MemberExpression" &&
    !n.callee.computed &&
    n.callee.object.name === "Math" &&
    n.callee.property.name === "abs" &&
    n.arguments.length === 1
  )
    return ["abs", arithmetic(n.arguments[0], arg, budget)];
  throw Error("unsupported numeric expression");
}
function bound(ast, x) {
  if (ast === "x") return x;
  if (typeof ast === "number") return ast;
  const [op, a, b] = ast,
    l = bound(a, x);
  if (op === "abs" || op === "neg") return l;
  const r = bound(b, x);
  return op === "*" ? l * r : l + r;
}
function numeric(fn) {
  assert.equal(fn.params.length, 1, "one array parameter required");
  const p = fn.params[0],
    t = p.typeAnnotation?.typeAnnotation;
  assert.ok(
    identifier(p) &&
      !p.optional &&
      /^[a-zA-Z_$][\w$]*$/.test(p.name) &&
      t?.type === "TSArrayType" &&
      t.elementType.type === "TSNumberKeyword" &&
      fn.body.body.length === 1,
  );
  const statement = fn.body.body[0];
  assert.equal(statement.type, "ReturnStatement");
  assert.notEqual(p.name, "Math");
  const stages = [];
  let n = statement.argument,
    reduce = false;
  while (n.type === "CallExpression") {
    const m = n.callee,
      cb = n.arguments[0];
    assert.ok(
      !n.optional &&
        m.type === "MemberExpression" &&
        !m.computed &&
        !m.optional &&
        cb?.type === "ArrowFunctionExpression" &&
        !cb.async &&
        cb.params.every((q) => identifier(q) && q.name !== "Math"),
    );
    if (m.property.name === "reduce") {
      assert.ok(
        !reduce &&
          !stages.length &&
          n.arguments.length === 2 &&
          n.arguments[1].value === 0 &&
          cb.params.length === 2 &&
          cb.body.type === "BinaryExpression" &&
          cb.body.operator === "+" &&
          cb.body.left.name === cb.params[0].name &&
          cb.body.right.name === cb.params[1].name,
        "requires ordered sum from zero",
      );
      reduce = true;
    } else {
      assert.ok(
        m.property.name === "map" &&
          n.arguments.length === 1 &&
          cb.params.length === 1 &&
          stages.length < 8,
        "only pure map chains",
      );
      stages.unshift(arithmetic(cb.body, cb.params[0].name, { nodes: 32 }));
    }
    n = m.object;
  }
  assert.ok(identifier(n) && n.name === p.name && (stages.length || reduce));
  const name = fn.id.name,
    key = "rustbucket.numeric." + hash([name, stages, reduce]);
  const max = stages.reduce((v, s) => {
    const limit = bound(s, v);
    assert.ok(limit < 1e120, "unbounded magnitude");
    return limit;
  }, 1e6);
  assert.ok(Number.isFinite(max));
  const insert =
    access(key) +
    " as ((xs: number[]) => " +
    (reduce ? "number" : "number[]") +
    " | undefined))?.(" +
    p.name +
    ") ?? ";
  return {
    name,
    key,
    kind: "numeric",
    stages,
    reduce,
    offset: statement.argument.range[0],
    insert,
    width: 1024,
    threshold: 1024,
  };
}
// Reject bindings which change the meaning of operations in the recognized grammar.
function checkBindings(ast) {
  const reserved = new Set([
    "Math",
    "Infinity",
    "Array",
    "globalThis",
    "eval",
    "__rbPair",
    "__rbResult",
  ]);
  for (const scope of analyze(ast, { sourceType: "module", lib: [] }).scopes) {
    for (const variable of scope.variables)
      assert.ok(!reserved.has(variable.name), "shadowed builtin");
    for (const ref of scope.references)
      if (ref.identifier.name === "eval") throw Error("dynamic code");
  }
}
// Only recognize exact, single-argument string operations. Never execute a regexp from source.
function stringModel(fn) {
  const p = fn.params[0],
    body = fn.body,
    call = body.callee;
  assert.ok(
    fn.params.length === 1 &&
      identifier(p) &&
      !p.optional &&
      p.typeAnnotation?.typeAnnotation.type === "TSStringKeyword" &&
      /^[a-zA-Z_$][\w$]*$/.test(p.name),
  );
  assert.ok(
    body.type === "CallExpression" &&
      !body.optional &&
      call.type === "MemberExpression" &&
      !call.optional &&
      !call.computed,
  );
  const a = body.arguments,
    onArg = (n) => identifier(n) && n.name === p.name;
  const re = (n) => n?.type === "Literal" && n.regex;
  let kind;
  if (
    onArg(call.object) &&
    call.property.name === "replace" &&
    a.length === 2 &&
    re(a[0])?.pattern === "\\s+" &&
    ["gu", "ug", "g"].includes(a[0].regex.flags) &&
    a[1].type === "Literal" &&
    a[1].value === " "
  )
    kind = "text";
  else if (
    re(call.object)?.pattern === "\\n" &&
    call.object.regex.flags === "" &&
    call.property.name === "test" &&
    a.length === 1 &&
    onArg(a[0])
  )
    kind = "line";
  else if (
    onArg(call.object) &&
    a.length === 0 &&
    ["trim", "trimStart", "trimEnd"].includes(call.property.name)
  )
    kind = call.property.name;
  else throw Error("unsupported text operation");
  const name = fn.id.name,
    key = "rustbucket.text." + hash([name, kind]);
  const insert =
    access(key) +
    " as ((s: string) => " +
    (kind === "line" ? "boolean" : "string") +
    " | undefined))?.(" +
    p.name +
    ") ?? ";
  return {
    kind,
    key,
    name,
    insert,
    offset: body.range[0],
    width: 1,
    threshold: null,
  };
}
// Recognize TypeDoc-style margin removal without assuming arbitrary dedent semantics.
const margin = String.raw`export function margin(text:string){
 const lines=text.split(/\r?\n/);
 while(lines.length && lines[0].search(/\S/)===-1){lines.shift();}
 while(lines.length && lines[lines.length-1].search(/\S/)===-1){lines.pop();}
 const minIndent=lines.reduce((indent,line)=>line.length?Math.min(indent,line.search(/\S/)):indent,Infinity);
 return lines.map((line)=>line.substring(minIndent)).join("\n");
}`;
async function dedent(fn) {
  const shape = (await parse(margin)).body[0].declaration;
  shape.id.name = fn.id.name;
  same(shape, fn, new Map());
  const name = fn.id.name,
    key = "rustbucket.dedent." + hash(name);
  return {
    name,
    key,
    kind: "dedent",
    width: 1,
    threshold: null,
    offset: fn.body.range[0] + 1,
    insert:
      "const __rbResult = " +
      access(key) +
      " as ((s:string)=>string|undefined))?.(text); if (__rbResult !== undefined) return __rbResult; ",
  };
}

function exported(n) {
  if (direct(n)) return [n.declaration];
  const d = n.declaration;
  if (
    n.type !== "ExportNamedDeclaration" ||
    d?.type !== "VariableDeclaration" ||
    d.kind !== "const" ||
    d.declare
  )
    return [];
  return d.declarations
    .filter(
      (v) => identifier(v.id) && v.init?.type === "ArrowFunctionExpression",
    )
    .map((v) => ({ ...v.init, id: v.id }));
}

async function context(source) {
  const ast = await parse(source);
  assert.ok(!source.includes("rustbucket."), "already patched");
  checkBindings(ast);
  return ast.body.flatMap(exported);
}
export async function inspectBoundaries(source) {
  const exports = await context(source);
  assert.ok(exports.length <= 256, "scope inspection to 256 exports");
  const candidates = [],
    skipped = [];
  for (const fn of exports) {
    const name = fn.id.name;
    try {
      const [m] = await select(source, [name], exports);
      if (m.threshold === null) {
        candidates.push({
          name,
          kind: m.kind,
          patchAt: name,
          stages: [
            {
              text: "collapse ECMAScript whitespace",
              line: "detect LF",
              dedent: "remove common indentation",
              trim: "trim both edges",
              trimStart: "trim leading whitespace",
              trimEnd: "trim trailing whitespace",
            }[m.kind],
          ],
          width: 1,
          minimum: null,
          unit: "UTF-16 code units",
          rationale: "Require measured cold activation before routing a string",
        });
        continue;
      }
      candidates.push({
        name,
        kind: m.kind,
        patchAt: m.caller ?? name,
        stages:
          m.kind === "distance"
            ? ["score queries", "keep grouping in TypeScript"]
            : [
                ...m.stages.map(() => "map"),
                ...(m.reduce ? ["ordered sum"] : []),
              ],
        width: m.width,
        minimum: m.threshold,
        unit: m.kind === "distance" ? "cumulative cells" : "array length",
        rationale:
          m.kind === "distance"
            ? "Share the query across a bounded group of names"
            : "Fuse the array pipeline without intermediate arrays",
      });
    } catch {
      skipped.push({ name, reason: "unsupported or ambiguous boundary" });
    }
  }
  return { schema: "rustbucket/boundaries-v1", candidates, skipped };
}
export async function plan(source, names) {
  return select(source, names, await context(source));
}
async function select(source, names, exports) {
  assert.ok(
    names.length && names.length <= 16 && new Set(names).size === names.length,
  );
  const models = [];
  for (const name of names) {
    assert.match(name, /^[a-z][A-Za-z0-9]{0,63}$/);
    const selected = exports.filter((f) => f.id.name === name);
    assert.equal(selected.length, 1, "one direct export required");
    const fn = selected[0];
    assert.ok(!fn.async && !fn.generator && !fn.typeParameters && !fn.declare);
    const m =
      fn.type === "ArrowFunctionExpression"
        ? stringModel(fn)
        : fn.params.length === 2
          ? distance(fn, exports, await parse(grammar))
          : fn.params[0]?.typeAnnotation?.typeAnnotation.type ===
              "TSStringKeyword"
            ? await dedent(fn)
            : numeric(fn);
    if (m.end) {
      m.remove = source.slice(m.offset, m.end);
      m.insert = m.insert.replace(
        "\n",
        m.remove.includes("\r\n") ? "\r\n" : "\n",
      );
    }
    models.push(m);
  }
  return models;
}
function expression(node) {
  if (node === "x") return "x";
  if (typeof node === "number") return node + ".0_f64";
  const [op, a, b] = node;
  if (op === "neg") return "(-" + expression(a) + ")";
  return op === "abs"
    ? "(" + expression(a) + ").abs()"
    : "(" + expression(a) + " " + op + " " + expression(b) + ")";
}
export function emit(model) {
  const { name, kind, stages, reduce } = model;
  if (["text", "line", "dedent", "trim", "trimStart", "trimEnd"].includes(kind))
    return {
      contract:
        "export interface Input { text: string; }\nexport interface Output { value: " +
        (kind === "line" ? "boolean" : "string") +
        "; }\nexport declare function " +
        name +
        "(input: Input): Output;\n",
      rust: readFileSync(
        new URL(
          "./" + (kind.startsWith("trim") ? "trim" : kind) + ".rs.in",
          import.meta.url,
        ),
        "utf8",
      ).replace(
        "$TRIM",
        { trimStart: "trim_start_matches", trimEnd: "trim_end_matches" }[
          kind
        ] ?? "trim_matches",
      ),
    };
  const distance = kind === "distance";
  const input = distance
    ? "query: string; values: string[];"
    : "values: number[];" + (reduce ? " seed: number;" : "");
  const output = reduce ? "total: number;" : "values: number[];";
  const contract =
    "export interface Input { " +
    input +
    " }\nexport interface Output { " +
    output +
    " }\nexport declare function " +
    name +
    "(input: Input): Output;\n";
  const template = readFileSync(
    new URL(distance ? "./distance.rs.in" : "./numeric.rs.in", import.meta.url),
    "utf8",
  );
  const rust = distance
    ? template
        .replaceAll("$CASE", model.penalty)
        .replaceAll("$MISMATCH", model.mismatch)
    : template
        .replace(
          "$INIT",
          reduce
            ? "let mut total = input.seed;"
            : "let mut values = Vec::with_capacity(input.values.len());",
        )
        .replace(
          "$MAP",
          stages
            .filter((s) => s !== "x")
            .map((s) => {
              const e = expression(s);
              return (
                "let x = " +
                (e.startsWith("(") && e.endsWith(")") && !e.endsWith(".abs()")
                  ? e.slice(1, -1)
                  : e) +
                ";"
              );
            })
            .join("\n        "),
        )
        .replace("$EMIT", reduce ? "total += x;" : "values.push(x);")
        .replace("$OUTPUT", reduce ? "total" : "values");
  return { contract, rust };
}
export function vectors(m) {
  const items = [];
  let seed = 612;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const text = (n) =>
    Array.from({ length: n }, () => "AzB0 a-b_!\0"[next() % 11]).join("");
  const add = (input) => items.push({ input, expected: reference(m, input) });
  if (
    ["text", "line", "dedent", "trim", "trimStart", "trimEnd"].includes(m.kind)
  ) {
    if (m.kind === "dedent" || m.kind.startsWith("trim")) {
      for (const text of [
        "\r",
        " a\r",
        "\n  a\n \n  b \n",
        "  💬\r\n\t b\r\n",
        "  a\n\n   b\n ",
        "\u00a0a\n\ufeffb",
        "\u0085foo\u0085",
        "  \r\n\n",
      ])
        add({ text });
      for (let i = 0; i < 96; i++)
        add({
          text: Array.from(
            { length: 1 + (next() % 8) },
            () => " ".repeat(next() % 8) + text(next() % 19),
          ).join(i % 2 ? "\r\n" : "\n"),
        });
    }
    for (const text of [
      "",
      "a\tb \nc",
      "\ufeff\u0085\u00a0😀",
      "\r\n",
      "\u0000",
      "x".repeat(65535) + "\n",
    ])
      add({ text });
    for (let start = 0; start < 65536; start += 512) {
      let text = "";
      for (let code = start; code < start + 512; code++)
        if (code < 0xd800 || code > 0xdfff)
          text += "a" + String.fromCharCode(code).repeat(2);
      add({ text });
    }
  } else if (m.kind === "distance") {
    add({ query: "", values: ["", "a"] });
    add({ query: "Az", values: ["az", "XY", "Az", "aZ", "Az"] });
    add({ query: "a".repeat(256), values: ["b".repeat(256)] });
    for (const n of [1, 31, 32, 33, 63, 64, 65, 127, 128, 129, 255, 256]) {
      const query = "a".repeat(n - 1) + "b";
      add({ query, values: [query, "b".repeat(n), "a", "a".repeat(n), "B"] });
    }
    for (let i = 0; i < 128; i++)
      add({
        query: text(next() % 42),
        values: Array.from({ length: 1 + (next() % 13) }, () =>
          text(next() % 42),
        ),
      });
  } else {
    for (const values of [[], [0, 1, -1], [-1e6, 1e6, 0.25, -0.5]])
      add({ values, ...(m.reduce ? { seed: 0 } : {}) });
    for (let i = 0; i < 128; i++)
      add({
        values: Array.from(
          { length: i === 0 ? 1024 : next() % 100 },
          () => next() / 4096 - 500000,
        ),
        ...(m.reduce ? { seed: 0 } : {}),
      });
  }
  return items;
}
