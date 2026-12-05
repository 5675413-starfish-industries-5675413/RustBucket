import { generate } from "../tests/verification/corpus.js";
import { replayCorpus, runDifferential } from "../tests/verification/runner.js";
const corpus = process.env.VERIFICATION_REPLAY
  ? await replayCorpus(process.env.VERIFICATION_REPLAY)
  : generate(
      process.env.VERIFICATION_SEEDS?.split(",").map(Number),
      process.env.VERIFICATION_ROUNDS === undefined
        ? undefined
        : Number(process.env.VERIFICATION_ROUNDS),
    );
await runDifferential({
  corpus,
  ...(process.env.VERIFICATION_ID ? { id: process.env.VERIFICATION_ID } : {}),
  ...(process.env.FROZEN_COMPARISON
    ? { frozenRoot: process.env.FROZEN_COMPARISON }
    : {}),
});
