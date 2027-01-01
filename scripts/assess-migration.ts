import { discover } from "./migration/discovery.js";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  assessProject,
  auditAssessment,
  unseal,
} from "./migration/assessment.js";
import {
  auditHandoff,
  createHandoff,
  decisionTemplate,
  verifyProject,
  auditChecks,
  migrationStatus,
  auditStatus,
} from "./migration/handoff.js";
try {
  const [mode, ...a] = process.argv.slice(2);
  if (mode === "discover" && a.length === 2) {
    const { inventory, hints } = await discover(a[0]!, a[1]!);
    console.log(
      JSON.stringify({
        status: "review-required",
        entries: inventory.entries,
        files: inventory.sources.length,
        unresolvedHints: hints.filter((h) => h.candidates.length !== 1).length,
      }),
    );
  } else if (mode === "assess" && a.length === 2) {
    const r = await assessProject(a[0]!, a[1]!);
    await writeFile(
      resolve(a[1]!, "decisions.template.json"),
      JSON.stringify(decisionTemplate(r), null, 2) + "\n",
      { mode: 0o600 },
    );
    console.log(
      JSON.stringify({
        status: "assessed",
        files: Object.keys(r.inventory).length,
        imports: r.imports.length,
        findings: r.findings.length,
      }),
    );
  } else if (mode === "handoff" && a.length === 3) {
    const r = await createHandoff(a[0]!, a[1]!, a[2]!);
    const blocked = r.decisions.findings.some((f) => f.action === "block");
    console.log(
      JSON.stringify({
        status: blocked ? "blocked" : "handoff-created",
        findings: r.decisions.findings.length,
      }),
    );
    if (blocked) process.exitCode = 1;
  } else if (mode === "verify" && a.length === 3) {
    if (a[1] !== "original" && a[1] !== "replacement")
      throw new Error("Unknown check stage");
    const r = await verifyProject(a[0]!, a[1], a[2]!);
    console.log(
      JSON.stringify({
        status: r.status,
        checks: r.results.length,
        problems: r.problems,
      }),
    );
    if (r.status !== "passed") process.exitCode = 1;
  } else if (mode === "status" && a.length === 6) {
    const r = await migrationStatus(a[0]!, a[1]!, a[2]!, a[3]!, a[4]!, a[5]!);
    console.log(JSON.stringify(r));
    process.exitCode =
      r.status === "checked" ? 0 : r.status === "blocked" ? 1 : 2;
  } else if (mode === "audit" && (a.length === 1 || a.length === 2)) {
    const r = await unseal(a[0]!);
    if (r.schema === "rustbucket/assessment-v1" && a.length === 1)
      await auditAssessment(a[0]!);
    else if (r.schema === "rustbucket/handoff-v1" && a.length === 1)
      await auditHandoff(a[0]!);
    else if (r.schema === "rustbucket/project-checks-v1" && a.length === 2) {
      if (r.stage !== "original" && r.stage !== "replacement")
        throw new Error("Unknown stage");
      await auditChecks(a[0]!, await auditHandoff(a[1]!), r.stage);
    } else if (r.schema === "rustbucket/migration-status-v1" && a.length === 1)
      await auditStatus(a[0]!);
    else throw new Error("Unknown evidence or missing handoff for check audit");
    console.log(
      JSON.stringify({
        status: "audited",
        schema: r.schema,
        stage: r.status ?? null,
      }),
    );
  } else
    throw new Error(
      "Usage: assess-migration discover PROJECT NEW_DIR | assess CONFIG NEW_DIR | handoff ASSESSMENT DECISIONS NEW_DIR | verify HANDOFF original|replacement NEW_DIR | status HANDOFF ORIGINAL_CHECKS_OR_- REPLACEMENT_CHECKS_OR_- BASELINE_OR_- CANDIDATE_OR_- NEW_DIR | audit DIR [HANDOFF]",
    );
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
}
