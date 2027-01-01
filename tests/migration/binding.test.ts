import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, writeFile, readFile, rm, access } from "node:fs/promises";
import { binding, describe, parseContract } from "../../distribution/bind.js";

const spec = (fields: string) =>
  "export interface Message {" +
  fields +
  "}\nexport declare function echo(x: Message): Message;";
for (const [reason, code] of Object.entries({
  behavior: spec("n:number") + "throw new Error('never executed')",
  any: spec("n:any"),
  optionalFunction: spec("cb?:()=>void"),
  promise: spec("v:Promise<string>"),
  bigint: spec("v:bigint"),
  dictionary: spec("[key:string]: string"),
  undefined: spec("x:string|undefined"),
  union: spec("v:string|number"),
  tuple: spec("v:[string,number]"),
  recursive: spec("selfRef:Message[]"),
  external: spec("m:Other"),
  computed: spec("['name']: string"),
  duplicate: spec("field:string;field:boolean"),
  collision: spec("fooBar:string;foo_bar:boolean"),
  prototype: spec("constructor:string"),
  overload:
    spec("value:number") + "export declare function echo(a:Message):Message;",
  generic: spec("item:number").replace("echo(", "echo<T>("),
  argument: spec("value:number").replace("x: Message", "x?: Message"),
  return: spec("v:string").replace("): Message", "): Promise<Message>"),
  inherited: spec("v:boolean").replace("Message {", "Message extends X {"),
  unknownInput: spec("v:string").replace("x: Message", "x: Unknown"),
  unsafeName: spec("hello$:boolean"),
})) {
  test("binding rejects " + reason, async () => {
    await assert.rejects(parseContract(code));
  });
}
test("binding preview and deterministic generation preserve distinct nullable and missing states", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "rustbucket-codegen-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const contract = join(root, "boundary.ts"),
    component = join(root, "logic.rs"),
    out = join(root, "output");
  await writeFile(
    contract,
    spec(
      "readonly itemId:string; value?:Array<number|null>|null; type:boolean",
    ),
  );
  await writeFile(
    component,
    "pub fn run(x:crate::model::Message)->Result<crate::model::Message,String>{Ok(x)}",
  );
  const preview = await describe(contract);
  assert.match(preview.rust, /Optional<Option<Vec<Option<f64>>>>/);
  assert.match(preview.rust, /r#item_id: String => "itemId"/);
  assert.match(preview.typescript, /readonly itemId: string/);
  const a = await binding("generate", contract, component, out);
  const b = await binding("generate", contract, component, join(root, "other"));
  assert.deepEqual(a, b);
  assert.equal(
    (await binding("check", contract, component, out)).identity,
    a.identity,
  );
  await assert.rejects(binding("generate", contract, component, out), /EEXIST/);
  const generated = join(out, "src", "model.rs");
  const before = await readFile(generated);
  await writeFile(generated, "edited");
  await assert.rejects(binding("check", contract, component, out), /drift/);
  await writeFile(generated, before);
  await writeFile(component, "// changed");
  await assert.rejects(binding("check", contract, component, out), /drift/);
  await writeFile(contract, spec("invalid:unknown"));
  const dest = join(root, "invalid");
  await assert.rejects(binding("generate", contract, component, dest));
  await assert.rejects(access(dest));
});
test("binding refuses exponential value expansion", async () => {
  const layers = Array.from(
    { length: 11 },
    (_, i) =>
      "export interface R" +
      i +
      " {" +
      (i === 10 ? "x:number" : "a:R" + (i + 1) + "; b:R" + (i + 1)) +
      "}",
  );
  await assert.rejects(
    parseContract(
      layers.join("\n") + "export declare function echo(msg:R0):R0;",
    ),
    /expansion/,
  );
});
