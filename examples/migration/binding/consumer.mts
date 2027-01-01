import {
  createBinding,
  type Request,
  type Summary,
} from "./generated/index.mjs";
import { summarize } from "./original.js";
import type {
  Request as OriginalInput,
  Summary as OriginalOutput,
} from "./contract.js";

// Both directions matter. A declaration can compile but narrow a consumer's input.
type Both<A, B> = [A, B] extends [B, A] ? true : false;
const input: Both<Request, OriginalInput> = true;
const output: Both<Summary, OriginalOutput> = true;
export const binding = createBinding(summarize);
if (!input || !output) throw Error("unexpected type drift");
if (false) {
  // @ts-expect-error explicit undefined is distinct from an absent value
  binding.call({ readings: [], minValue: 0, calibration: undefined });
  // @ts-expect-error the threshold is required
  binding.call({ readings: [] });
  // @ts-expect-error arrays of strings cannot be passed as calibration numbers
  binding.call({ readings: [], minValue: 0, calibration: ["1"] });
}
