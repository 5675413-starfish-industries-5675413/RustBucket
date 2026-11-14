# Error catalog

`error-catalog.json` is authoritative for status, code, and exact message.
Every JSON error is exactly `{"error":{"code":CODE,"message":MESSAGE}}`.
No framework-specific fields, input contents, SQL errors, or stack traces.
Unknown routes use not_found; wrong methods use method_not_allowed and Allow.
HEAD errors carry status/headers but no body per HTTP semantics.

Precedence and failure ambiguity are specified in behavior.md. Invalid JSON,
duplicate decoded keys, unpaired surrogates, and invalid UTF-8 are bad_request.
Invalid root/events shape is invalid_batch, invalid event fields invalid_event,
and all invalid query arguments bad_request. Duplicate IDs are evaluated only
after validation and write admission. A valid but unavailable operation is 503.
