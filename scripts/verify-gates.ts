import { gateSelfTest } from "../tests/verification/gates.js";
await gateSelfTest(process.env.VERIFICATION_ID);
