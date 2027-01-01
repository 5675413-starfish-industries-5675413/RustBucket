# G6.17 release review

**Ready for code review on the local Mac.** Version 0.14.0 adds one
`rustbucket` entry point and keeps the ten existing binaries. See the
[installation guide](migration-cli-v1.md) and the [verification record](evidence/migration-onboarding-v1-gate.json).
The package remains private. No npm publication, GitHub push or deployment
is part of these checks.

## What onboarding found

| Project scope | Sources | Suggested entries | Candidate exports | Assessment |
| --- | ---: | ---: | --- | --- |
| SQL Formatter 15.10.1 | 171 | 2 | equalizeWhitespace, isMultiline | 791 imports, 189 findings |
| TypeDoc 0.28.20, src/lib | 191 | 1 | dedent, editDistance | Paused for explicit checks |
| JSON Server 1.0.0-beta.15 | 16 | 1 | None | 76 imports, 77 findings |

SQL Formatter exposed a gap in matching split CommonJS and ESM builds.
Discovery now considers the corresponding source entry when it is unique.
One metadata hint remained unresolved. Both SQL Formatter and JSON Server
produced four proposed pnpm checks. The assessment audits passed. Neither
project's suggested commands ran during onboarding. Each finding remained
blocked for an explicit decision.

The full TypeDoc repository exceeded the existing discovery limit. Scoping
to its library recovered both expected exports. That scope lacked its own
manifest and lockfile. The CLI refused to plan with missing check commands.
One file, `utils/options/declaration.ts`, could not be screened for supported
translation patterns. The TypeDoc result covers a component only.

The CLI found no supported batch pattern in JSON Server. Its separate
handwritten integration still passed the release qualification with 127
official and two nested tests on both sides, 10,206 differential cases,
a rejected enable attempt and successful rollback. Pattern matching and
qualification answer different questions.

## Evidence and distribution

Both installer variants exercised discovery and the unified entry point.
The offline tarball includes five locked JavaScript dependencies with
licenses. It installed with an empty npm cache, network resolution disabled
and lifecycle scripts disabled. Rust builds and upstream integration recipes
have separate prerequisites.

The report command rechecked the [existing G6.16 measurements](migration-economics-results-v1.md)
and recalculated the economic decisions for all three jobs. All remained
on the original implementation. Changes to workflow, capture and cost
pins were rejected for both projects. No new application performance
claim was made.

## Review boundaries

The working tree includes earlier migration work on top of the last
commit. Review the cumulative patch against the base recorded in the gate.
The milestone file list is relative to the G6.16 local delivery. Do not
apply both patches to the same tree. CI now requests the offline checks
in addition to the standard installation. Hosted CI is outstanding.
Production workload qualification still requires the dedicated environment,
approved observation window and reviewed prices documented in G6.16.
