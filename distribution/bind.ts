import assert from "node:assert/strict";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import type { TSESTree as T } from "@typescript-eslint/types";
import { parsers } from "prettier/plugins/typescript";
import type { ParserOptions } from "prettier";
import { hash } from "../scripts/migration/runner.js";

const rustField = (key: string) =>
  key.replace(/[A-Z]/g, (c) => "_" + c.toLowerCase()).replace(/_+/g, "_");
type Shape = { kind: string; nullable?: boolean; item?: Shape };
interface Field {
  name: string;
  optional: boolean;
  readonly: boolean;
  shape: Shape;
}
interface Contract {
  name: string;
  input: string;
  output: string;
  records: Record<string, Field[]>;
}

function shape(t: T.TypeNode | undefined, depth = 0): Shape {
  assert.ok(t && depth < 12, "Explicit, bounded types required");
  switch (t.type) {
    case "TSStringKeyword":
      return { kind: "string" };
    case "TSNumberKeyword":
      return { kind: "number" };
    case "TSBooleanKeyword":
      return { kind: "boolean" };
    case "TSArrayType":
      return { kind: "array", item: shape(t.elementType, depth + 1) };
    case "TSTypeReference": {
      assert.ok(
        t.typeName.type === "Identifier",
        "Qualified references unsupported",
      );
      const kind = t.typeName.name;
      if (kind === "Array" && t.typeArguments?.params.length === 1)
        return {
          kind: "array",
          item: shape(t.typeArguments.params[0], depth + 1),
        };
      assert.ok(
        !t.typeArguments && /^[A-Z][A-Za-z0-9]*$/.test(kind),
        "Unsupported reference",
      );
      return { kind };
    }
    case "TSUnionType": {
      const rest = t.types.filter((x) => x.type !== "TSNullKeyword");
      assert.ok(
        t.types.length === 2 && rest.length === 1,
        "Only T | null unions supported",
      );
      return { ...shape(rest[0], depth + 1), nullable: true };
    }
    default:
      throw new Error("Unsupported type " + t.type);
  }
}

export async function parseContract(text: string): Promise<Contract> {
  const ast = (await parsers.typescript!.parse(text, {
    filepath: "contract.ts",
  } as ParserOptions)) as T.Program;
  const records: Contract["records"] = Object.create(null);
  let fn: T.TSDeclareFunction | undefined;
  for (const statement of ast.body) {
    assert.ok(
      statement.type === "ExportNamedDeclaration" && statement.declaration,
      "Only exported interfaces and one function declaration supported",
    );
    const d = statement.declaration;
    if (d.type === "TSDeclareFunction") {
      assert.ok(
        !fn &&
          d.declare &&
          !d.typeParameters &&
          !d.async &&
          !d.generator &&
          d.params.length === 1,
        "One synchronous unary function required",
      );
      fn = d;
      continue;
    }
    assert.ok(
      d.type === "TSInterfaceDeclaration" &&
        !d.typeParameters &&
        !d.extends.length,
      "Only plain interfaces supported",
    );
    const name = d.id.name;
    assert.ok(
      /^[A-Z][A-Za-z0-9]{0,63}$/.test(name) &&
        ![
          "Array",
          "ReadonlyArray",
          "Number",
          "String",
          "Boolean",
          "Optional",
          "Option",
          "Vec",
          "Self",
          "InputValue",
          "OutputValue",
          "Binding",
          "BindingStatus",
          "Result",
          "Some",
          "None",
          "Ok",
          "Err",
          "IDENTITY",
        ].includes(name) &&
        !name.startsWith("Js") &&
        !name.startsWith("Neon") &&
        !Object.hasOwn(records, name),
      "Invalid or duplicate record " + name,
    );
    assert.ok(
      d.body.body.length > 0 && d.body.body.length <= 64,
      "Require 1–64 fields",
    );
    const fields = new Set<string>();
    records[name] = d.body.body.map((f) => {
      assert.ok(
        f.type === "TSPropertySignature" &&
          !f.computed &&
          !f.static &&
          f.key.type === "Identifier",
        "Only data properties supported",
      );
      const key = f.key.name;
      assert.ok(
        /^[a-z][A-Za-z0-9_]{0,63}$/.test(key) &&
          !(key in Object.prototype) &&
          !["self", "super", "crate"].includes(key) &&
          !fields.has(rustField(key)),
        "Invalid or duplicate field " + key,
      );
      fields.add(rustField(key));
      return {
        name: key,
        optional: f.optional,
        readonly: f.readonly,
        shape: shape(f.typeAnnotation?.typeAnnotation),
      };
    });
  }
  const param = fn?.params[0];
  assert.ok(
    fn?.id &&
      /^[a-z][a-zA-Z0-9_]*$/.test(fn.id.name) &&
      param?.type === "Identifier" &&
      !param.optional &&
      param.name !== "this",
    "Expected export declare function name(input: Request): Response",
  );
  const input = shape(param.typeAnnotation?.typeAnnotation),
    output = shape(fn.returnType?.typeAnnotation);
  assert.ok(
    !input.nullable &&
      !output.nullable &&
      records[input.kind] &&
      records[output.kind],
    "Input and output must name interfaces",
  );
  assert.ok(Object.keys(records).length <= 32, "Too many records");
  const active = new Set<string>(),
    depths = new Map<string, number>();
  function height(s: Shape): number {
    if (s.item) return 1 + height(s.item);
    if (["string", "boolean", "number"].includes(s.kind)) return 1;
    const cached = depths.get(s.kind);
    if (cached) return cached;
    const fields = records[s.kind];
    assert.ok(
      fields && !active.has(s.kind),
      "Unknown or recursive record " + s.kind,
    );
    active.add(s.kind);
    const depth = 1 + Math.max(...fields.map((f) => height(f.shape)));
    active.delete(s.kind);
    depths.set(s.kind, depth);
    return depth;
  }
  assert.ok(
    Math.max(height(input), height(output)) <= 16,
    "Record nesting limit",
  );
  assert.equal(depths.size, Object.keys(records).length, "Unused record");
  // A small DAG can otherwise generate exponentially large inline Rust records.
  let expanded = 0;
  function count(s: Shape) {
    assert.ok(++expanded <= 1024, "Record expansion limit");
    if (s.item) count(s.item);
    else for (const f of records[s.kind] ?? []) count(f.shape);
  }
  count(input);
  count(output);
  return { name: fn.id.name, input: input.kind, output: output.kind, records };
}

function typeName(s: Shape, rust: boolean): string {
  const value = s.item
    ? (rust ? "Vec" : "Array") + "<" + typeName(s.item, rust) + ">"
    : rust
      ? ((
          { string: "String", boolean: "bool", number: "f64" } as Record<
            string,
            string
          >
        )[s.kind] ?? s.kind)
      : s.kind;
  return s.nullable
    ? rust
      ? "Option<" + value + ">"
      : value + " | null"
    : value;
}
function render(contract: Contract, identity?: string) {
  let ts = "",
    rs = "pub use crate::bridge::Optional;\nuse crate::bridge::record;\n";
  if (identity) rs += 'pub const IDENTITY: &str = "' + identity + '";\n';
  rs +=
    "pub type InputValue = " +
    contract.input +
    ";\npub type OutputValue = " +
    contract.output +
    ";\n";
  for (const [name, fields] of Object.entries(contract.records)) {
    ts += "export interface " + name + " {\n";
    rs += "record!(" + name + " {\n";
    for (const f of fields) {
      ts +=
        "  " +
        (f.readonly ? "readonly " : "") +
        f.name +
        (f.optional ? "?" : "") +
        ": " +
        typeName(f.shape, false) +
        ";\n";
      const ty = typeName(f.shape, true);
      rs +=
        "    r#" +
        rustField(f.name) +
        ": " +
        (f.optional ? "Optional<" + ty + ">" : ty) +
        ' => "' +
        f.name +
        '",\n';
    }
    ts += "}\n";
    rs += "});\n";
  }
  ts += `export interface BindingStatus {
  owner: "typescript" | "rust";
  reason: "default" | "disabled" | "artifact-unavailable" | "verification-failed" | "verified" | "native-failed";
  checked: number;
}
export interface Binding {
  call(input: ${contract.input}): ${contract.output};
  status(): BindingStatus;
  enable(cases: ReadonlyArray<{input: ${contract.input}; expected: ${contract.output}}>): BindingStatus;
  disable(): BindingStatus;
}
export declare function createBinding(original: (input: ${contract.input}) => ${contract.output}): Binding;
`;
  return { ts, rs };
}

async function source(file: string, limit: number) {
  assert.ok((await stat(file)).size <= limit, "Source size limit");
  const bytes = await readFile(file);
  assert.ok(bytes.length <= limit, "Source size limit");
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}
export async function describe(spec: string) {
  const contract = await parseContract(await source(spec, 65536));
  const { ts, rs } = render(contract);
  return {
    schema: "rustbucket/binding-preview-v1",
    contract,
    rust: rs,
    typescript: ts,
    signature:
      "pub fn run(input: crate::model::InputValue) -> Result<crate::model::OutputValue, String>",
  };
}
const json = (v: unknown) => JSON.stringify(v, null, 2) + "\n";
export async function binding(
  mode: "generate" | "check",
  spec: string,
  component: string,
  out: string,
) {
  const declaration = await source(spec, 65536),
    implementation = await source(component, 1048576);
  assert.ok(implementation.trim(), "Rust implementation required");
  const contract = await parseContract(declaration);
  const files: Record<string, string> = {
    "schema.json": json(contract),
    "src/component.rs": implementation,
  };
  for (const f of [
    "Cargo.toml",
    "Cargo.lock",
    "rust-toolchain.toml",
    "bridge.rs",
    "lib.rs",
    "index.mjs",
    "integrity.mjs",
    "platform.mjs",
    "build.mjs",
  ]) {
    files[f.endsWith(".rs") ? "src/" + f : f] = await readFile(
      new URL("../../distribution/binding/" + f, import.meta.url),
      "utf8",
    );
  }
  const identity = hash(json({ declaration, files }));
  const { ts, rs } = render(contract, identity);
  files["index.d.mts"] = ts;
  files["src/model.rs"] = rs;
  files["manifest.json"] = json({
    schema: "rustbucket/binding-v1",
    identity,
    contractSha256: hash(declaration),
    files: Object.fromEntries(
      Object.entries(files).map(([p, v]) => [p, hash(v)]),
    ),
  });
  if (mode === "generate") {
    await mkdir(dirname(out), { recursive: true });
    await mkdir(out, { mode: 0o700 });
    await mkdir(join(out, "src"));
  }
  for (const [file, data] of Object.entries(files)) {
    const path = join(out, file);
    if (mode === "generate") await writeFile(path, data, { flag: "wx" });
    else
      assert.equal(
        hash(await readFile(path)),
        hash(data),
        "Generated file drift: " + file,
      );
  }
  return {
    schema: "rustbucket/binding-v1",
    mode,
    identity,
    name: contract.name,
    files: Object.keys(files).length,
  };
}
