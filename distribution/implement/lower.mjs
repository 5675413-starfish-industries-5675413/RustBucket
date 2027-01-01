import assert from "node:assert/strict";
import { parsers } from "prettier/plugins/typescript";
import { hash } from "../decision/protocol.mjs";

// Lower a deliberately small language. Do not execute a user-supplied regexp.
function alphabet({ pattern, flags } = {}) {
  assert.equal(flags, "g", "requires global replacement");
  assert.match(pattern, /^\[[\x20-\x7e]+\]$/);
  assert.notEqual(pattern[1], "^", "negative character class");
  const set = new Set();
  for (let i = 1; i < pattern.length - 1; i++) {
    let c = pattern[i];
    if (c === "\\") {
      c = pattern[++i];
      assert.ok(
        i < pattern.length - 1 && "[]^-\\/".includes(c),
        "unsupported class escape",
      );
    } else
      assert.ok(
        c !== "]" && c !== "-",
        "ranges and multiple classes unsupported",
      );
    set.add(c);
  }
  return [...set];
}
function string(node) {
  assert.equal(node?.type, "Literal");
  assert.equal(typeof node.value, "string");
  assert.ok(
    node.value.isWellFormed() && Buffer.byteLength(node.value) <= 32,
    "unsupported replacement",
  );
  return node.value;
}
function references(ast, name) {
  let count = 0;
  const stack = [ast];
  while (stack.length) {
    const obj = stack.pop();
    if (!obj || typeof obj !== "object") continue;
    if (obj.type === "Identifier" && obj.name === name) count++;
    if (obj.type === "Identifier" && obj.name === "eval")
      throw Error("dynamic evaluation");
    for (const [key, child] of Object.entries(obj))
      if (!["loc", "range", "tokens", "comments", "parent"].includes(key))
        stack.push(child);
  }
  return count;
}
function substitutions(ast, fn, chars, replacement) {
  if (replacement.type === "Literal") {
    const template = string(replacement);
    assert.ok(
      !template.replace(/\$[&$]/g, "").includes("$"),
      "unsupported replacement interpolation",
    );
    return chars.map((c) => [
      c,
      template.replace(/\$[&$]/g, (m) => (m === "$&" ? c : "$")),
    ]);
  }
  const r = replacement;
  assert.ok(
    r.type === "ArrowFunctionExpression" &&
      !r.async &&
      r.params.length === 1 &&
      r.params[0].type === "Identifier",
  );
  const access = r.body;
  assert.ok(
    access.type === "MemberExpression" &&
      access.computed &&
      !access.optional &&
      access.object.type === "Identifier",
  );
  const index =
    access.property.type === "TSAsExpression"
      ? access.property.expression
      : access.property;
  assert.ok(index.type === "Identifier" && index.name === r.params[0].name);
  const name = access.object.name;
  assert.equal(references(ast, name), 2, "map must be private and immutable");
  const declaration = ast.body.find(
    (x) =>
      x.type === "VariableDeclaration" &&
      x.kind === "const" &&
      x.range[1] < fn.range[0] &&
      x.declarations.length === 1 &&
      x.declarations[0].id.name === name,
  );
  const map = declaration?.declarations[0].init;
  assert.equal(map?.type, "ObjectExpression", "literal map required");
  const values = new Map();
  for (const p of map.properties) {
    assert.ok(
      p.type === "Property" &&
        p.kind === "init" &&
        !p.computed &&
        !p.method &&
        !p.shorthand,
    );
    const c = string(p.key);
    assert.ok(
      chars.includes(c) && !values.has(c),
      "unexpected or duplicate mapping",
    );
    values.set(c, string(p.value));
  }
  assert.equal(values.size, chars.length, "incomplete mapping");
  return chars.map((c) => [c, values.get(c)]);
}
export async function lower(source, names) {
  assert.ok(
    names.length && names.length <= 16 && new Set(names).size === names.length,
  );
  assert.ok(!source.includes("rustbucket.generated."), "already patched");
  const ast = await parsers.typescript.parse(source, { filepath: "source.ts" });
  assert.equal(
    references(ast, "globalThis"),
    0,
    "globalThis referenced or shadowed",
  );
  return names.map((name) => {
    assert.match(name, /^[a-z][a-zA-Z0-9_]{0,63}$/);
    const found = ast.body.filter(
      (s) =>
        s.type === "ExportNamedDeclaration" &&
        s.declaration?.type === "FunctionDeclaration" &&
        s.declaration.id.name === name,
    );
    assert.equal(found.length, 1, "one direct export required");
    const fn = found[0].declaration;
    assert.ok(
      !fn.async &&
        !fn.generator &&
        fn.params.length === 1 &&
        fn.body.body.length === 1,
      "requires pure single return",
    );
    const p = fn.params[0],
      ret = fn.body.body[0],
      call = ret.argument;
    assert.ok(
      p.type === "Identifier" &&
        !p.optional &&
        p.typeAnnotation?.typeAnnotation.type === "TSStringKeyword",
    );
    assert.match(p.name, /^[A-Za-z_][A-Za-z0-9_]*$/);
    assert.ok(!["globalThis", "Symbol", "Reflect"].includes(p.name));
    assert.ok(
      ret.type === "ReturnStatement" &&
        call?.type === "CallExpression" &&
        !call.optional &&
        call.arguments.length === 2,
    );
    const m = call.callee;
    assert.ok(
      m.type === "MemberExpression" &&
        !m.optional &&
        !m.computed &&
        m.property.name === "replace" &&
        m.object.type === "Identifier" &&
        m.object.name === p.name,
      "unsupported receiver",
    );
    const chars = alphabet(call.arguments[0].regex);
    const table = substitutions(ast, fn, chars, call.arguments[1]);
    const key = "rustbucket.generated." + hash([name, table]);
    const insert =
      "(globalThis.Reflect.get(globalThis, globalThis.Symbol.for(" +
      JSON.stringify(key) +
      ")) as ((v: string) => string | undefined) | undefined)?.(" +
      p.name +
      ") ?? ";
    return { name, key, table, offset: call.range[0], insert };
  });
}
export function rewrite(source, models, reverse = false) {
  let result = source;
  const order = models.toSorted((a, b) => b.offset - a.offset);
  for (const { offset, insert, remove = "" } of reverse
    ? order.reverse()
    : order) {
    const previous = reverse ? insert : remove;
    assert.equal(
      result.slice(offset, offset + previous.length),
      previous,
      "patch context changed",
    );
    result =
      result.slice(0, offset) +
      (reverse ? remove : insert) +
      result.slice(offset + previous.length);
  }
  return result;
}
function escapeRust(text) {
  return Array.from(
    text,
    (c) => "\\u{" + c.codePointAt(0).toString(16) + "}",
  ).join("");
}
export function rust({ table }) {
  return `use crate::model::{Input, Output};

pub fn run(input: Input) -> Result<Output, String> {
    if input.text.len() > 32768 {
        return Err("text outside domain".into());
    }
    let mut text = String::with_capacity(input.text.len());
    for c in input.text.chars() {
        match c {
${table.map(([c, s]) => "            '" + escapeRust(c) + "' => text.push_str(\"" + escapeRust(s) + '"),').join("\n")}
            other => text.push(other),
        }
    }
    Ok(Output { text })
}
`;
}
export function cases({ table }) {
  const alphabet = table.map(([c]) => c).join("");
  const pool = [
    ...alphabet,
    "a",
    "$",
    "\0",
    "\r",
    "\n",
    "\u0301",
    "🎉",
    "中",
    "é",
  ];
  let seed = 611;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const samples = [
    "",
    alphabet,
    alphabet.repeat(2),
    ...Array.from({ length: 128 }, (_, i) => String.fromCharCode(i)),
    "é🎉中",
    "\u0000\r\n",
    alphabet[0].repeat(32768),
    "🎉".repeat(8192),
  ];
  for (const a of alphabet) for (const b of alphabet) samples.push(a + b);
  for (let i = 0; i < 512; i++)
    samples.push(
      Array.from(
        { length: next() % 129 },
        () => pool[next() % pool.length],
      ).join(""),
    );
  const map = new Map(table);
  return samples.map((text) => ({
    input: { text },
    expected: { text: Array.from(text, (c) => map.get(c) ?? c).join("") },
  }));
}
