# Independent raw-evidence audit

`scripts/audit-benchmark-evidence.py` audits existing measurement directories
without running either service or changing benchmark settings. It is separate
from the frozen campaign code, so it can be developed while collection waits
for the required host power state.

From the repository root:

```sh
.venv/bin/python tests/report/test_evidence_audit.py
.venv/bin/python scripts/audit-benchmark-evidence.py \
  results/raw/rate-v3-500-a-001 results/raw/rate-v3-500-b-001 \
  --output ../outputs/audit-new.json
```

Alternatively, select the runs recorded by an existing controller:

```sh
.venv/bin/python scripts/audit-benchmark-evidence.py \
  --controller results/raw/rate-calibration-001 \
  --output ../outputs/calibration-audit-new.json
```

Use a new output filename. The tool refuses to overwrite an audit or write inside
an input run/controller directory. Duplicate trial identities, missing evidence,
path traversal, external symlinks, mismatched controller manifest hashes/statuses,
and contradictory validity fields fail the audit. A nonzero exit means evidence
errors; a zero exit does not mean all measurements were valid.

For each valid measurement, the existing independent reviewer reconstructs the
recorded requests, recomputes summaries from raw ledgers and samples, opens SQLite
read-only and compares persisted rows with acknowledgments and deterministic seed
data. The audit checks artifact and manifest hashes again after review to detect
concurrent changes. It records its own source hash for reproducibility.

For an invalid measurement, the audit verifies its recorded artifact hashes and
retains its original failure reasons. It explicitly makes no fresh database
assertion for those invalid runs. These runs remain excluded from valid
performance comparisons; verified file integrity never promotes them to valid.

This tool does not establish campaign completeness, five independent replications,
pairing, sustained capacity, thermal control, or a migration recommendation. Those
checks and replicated analysis are still required. Locally stored hashes detect
inconsistency, not coordinated replacement of both evidence and manifests.

The unit fixtures are synthetic attack cases, not performance observations.
Actual audit outcomes are recorded separately in `docs/progress.md` and the
delivery JSON files.
