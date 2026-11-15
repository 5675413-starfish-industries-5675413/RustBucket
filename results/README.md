# Measurement evidence

Bulk run directories under raw/ are ignored by Git. Each unique directory retains
raw request ledgers, k6 metrics/summary, whole-process samples, SQLite database,
independent verification, hashes and atomic valid/invalid manifest. Failed runs
are retained. Small reviewed summaries can live under docs/evidence/ with run IDs
and manifest hashes. Never mix smoke, preliminary and final comparison results.
