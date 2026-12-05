import { auditDifferential } from "../tests/verification/audit.js";
if (!process.argv[2]) throw new Error("Supply a differential report.json path");
console.log(JSON.stringify(await auditDifferential(process.argv[2]), null, 2));
