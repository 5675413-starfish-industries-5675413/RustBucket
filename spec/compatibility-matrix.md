# Contract-to-test catalog

Both targets run identical assertions. See docs/progress.md for dated results.

| Requirement                                                            | Executable tests        |
| ---------------------------------------------------------------------- | ----------------------- |
| One/max batch, canonical timestamps, Unicode, committed values         | C01, C02, C05, C08      |
| Shapes, required fields, null/types/extra fields; atomic validation    | C03._, C04._            |
| Body/ID/service/message boundaries                                     | C05, C06                |
| Strict Gregorian date range/format                                     | C07.*, C08              |
| Duplicate batch/storage/race and rollback                              | C09, C10                |
| Filters, AND, time bounds, binary order                                | C11, C13.*              |
| Default/max query limit; no unknown/duplicate query keys               | C12, C13.*              |
| Malformed JSON, duplicate decoded keys at all depths, surrogates/UTF-8 | C14.*, C15              |
| Content type/encoding, routing/method, precedence/error messages       | C16                     |
| Distinct concurrency, read/write overlap and ordering                  | C02, C10, C17           |
| Restart same path, independent persisted verification                  | C01, C09, C18           |
| Transaction crash before/after COMMIT                                  | F01                     |
| Startup failure, worker failure, count rejection                       | F02, F03, F04           |
| Schema columns/index order/collation/settings/read-only/integrity/hash | scripts/check-schema.py |
| Harness readiness/death/timeout/cleanup/target selection               | H01–H06                 |

| Byte/read/global bounds, release, error precedence | F05, F06, F07 |
| Pre-admission rejection/kill, graceful drain, disconnect ownership | F08, F09, F10, F11 |

Lifecycle stubs are never evidence of API conformance. Failure tests require an
explicit test binary and fail if it or a barrier is missing. Framing-level
malformed HTTP is excluded by behavior.md; completed framed body limits are C06.
