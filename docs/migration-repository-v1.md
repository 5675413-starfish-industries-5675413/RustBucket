# Assessing a large TypeScript repository

Use the private 0.15.0 CLI with Node 26.13.1. Start in an empty directory
outside the application, with the CLI installed as in the [CLI guide](migration-cli-v1.md).

```sh
rustbucket scope /absolute/path/to/project scopes > scope-result.json
pin=$(node -p 'require("./scope-result.json").pin')
rustbucket scope audit scopes "$pin"
```

Keep the pin separately. Open `scopes/review.md` and find the component
containing your candidate in `scopes/scope.json`. The run is a static review.
It never runs a project script, installs application dependencies or changes
routing. The original `init` and `plan` commands still work for smaller projects.

## How to read a component

- `scope.json` records the canonical project path, every selected file's size
  and digest, skipped paths, parser identity, cycles, candidate locations,
  components and output digests. Component IDs are local to this snapshot.
- `dependencies` lists components a component imports. `consumers` lists
  components directly importing it. Follow consumers to identify affected
  callers and tests. Test paths are filename and directory hints. A path
  alone provides no evidence that a test exercises the candidate.
- `part-0001/analysis.json` and its siblings record each owned file once.
  Inspect individual edges for source locations, syntax, type-only imports,
  resolution and targets. Cross-component links and findings start blocked.
  Review dynamic loading, missing or ambiguous targets and package mappings.
  An incomplete translation screen does not remove the file from assessment.
- `assessment.json` in each part is a proposed [G3 configuration](migration-assessment-v1.md).
  A root lockfile, unambiguous package manager, package scripts and entry
  points allow the CLI to generate a standard `report.json` and blocked
  `decisions.template.json`. For example, run `rustbucket assess audit scopes/part-0001`
  on a part containing a report. This checks the scoped evidence only.
  An import crossing a part boundary may appear unresolved in G3. Consult
  `analysis.json` for the repository-wide match and review it explicitly.

When checks are missing or workspace ownership is unclear, the part retains
its static analysis and a draft. The CLI lists the missing inputs in
`components[].problems`. Copy the draft to a new directory **outside the evidence tree**,
adjusting its relative `project` path
for the new location. Supply the real build and test commands for both
stages and their inputs. Verify all entries, test dependencies and native
build inputs before any handoff. Run `rustbucket assess assess CONFIG NEW_DIR`
and `rustbucket assess audit NEW_DIR` to check that reviewed configuration.
Never treat suggested commands or component boundaries as an approval.

## Partitioning and limits

RustBucket sorts the inventory, parses imports with the scope-aware G3
visitor and measures syntax nodes before allocating files. It walks the graph
iteratively, placing dependencies first and grouping strongly connected
files together. It packs compatible groups by package and source directory.
An oversized cycle is split, recorded with `split: true`, and linked across
parts. Treat the whole cycle as one review unit. File order is not a safe
migration order for such a cycle.

Resolution checks only enumerated paths. It considers relative imports,
extension substitutions, index files, exact package imports and named local
package exports. Build-output paths can suggest corresponding source paths.
These matches are heuristic. Conditional exports, tsconfig aliases, wildcard
maps, runtime hooks and computed specifiers require review. The scanner
does not execute a resolver or load arbitrary project configuration.
Generated, hidden, vendor and symbolic-link paths follow the original
discovery exclusions. Other non-JS resources require explicit inventory.

| Budget | Limit |
| --- | --- |
| Repository walk | 100,000 entries, 20,000 selected inputs, 128 MiB total |
| Individual source or lockfile | 4 MiB |
| Package manifest | 1 MiB |
| Component | 500 sources, 1,000 selected paths, 16 MiB including metadata, 200,000 syntax nodes |
| Evidence | 4 MiB per component artifact, 16 MiB index, 64 MiB graph, 192 MiB generated artifacts |

The planner also reserves space for boundary findings and long paths.
A malformed input, a single file over budget or excessive evidence stops
the run. Choose a narrower root or refactor the offending input and retry
into a fresh destination. Do not accept a partial directory after an error.

Audit checks the separate index pin, re-enumerates and re-parses the project,
reconstructs the partition, and compares the exact file set and contents.
Use the same toolchain and directory layout. Regenerate after changes.
A digest establishes consistency only when obtained from a trusted run.
Keep raw evidence private because it can include local paths, package metadata
and script definitions. No performance or economic conclusion follows from
a successful assessment.
