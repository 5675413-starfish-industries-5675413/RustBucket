# Reporting selected independent pairs

`scripts/report-replicated-pairs.py` rechecks each A/B pair from raw ledgers,
samples and persisted SQLite data before exporting a CSV, JSON summary and
PNG/SVG chart. It leaves the frozen campaign and measurement implementation
unchanged. Example using two existing smoke pairs:

```sh
.venv/bin/python tests/report/test_replicated_pairs.py
.venv/bin/python scripts/report-replicated-pairs.py \
  --pair results/raw/interleaved-mixed-smoke-001-01-typescript \
         results/raw/interleaved-mixed-smoke-001-01-rust \
  --pair results/raw/interleaved-mixed-smoke-001-02-typescript \
         results/raw/interleaved-mixed-smoke-001-02-rust \
  --output ../outputs/replicated-report-new
```

The output directory must be new and outside the input run directories. Source
and output hashes appear in `provenance.json`. The CSV includes run IDs and
manifest hashes, idle/steady/peak measured-window RSS, service and generator CPU,
successful event/GET throughput, per-endpoint successful p50/p95/p99, all
non-success outcomes, rejections, network failures, 5xx and generator drops.

Each plot point represents one independent trial. Horizontal lines are medians;
JSON also gives per-trial minimum, maximum and valid sample count. Missing latency
remains absent; it is never silently converted to zero. Successful latency must
be read together with error counts. No request-pooled confidence interval or
significance assertion is made.

The tool rejects duplicate run or pair identities, overlapping execution,
invalid measurements, different profiles/environments/recorders and variant
binary changes. Source timestamps, host digest, actual platform, experimental
scope and native SQLite differences remain visible in the report.

This is an explicitly selected pair set, not a campaign acceptance check.
Campaign coverage, capacity curves, recovery timelines and the final migration
decision remain separate work. Smoke inputs remain `smoke-not-publishable` even
when multiple independent pairs are available. The current successful invocation
validates reporting functionality; it is not the missing full measurement.
