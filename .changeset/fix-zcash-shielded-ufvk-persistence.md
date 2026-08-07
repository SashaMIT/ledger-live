---
"@ledgerhq/coin-bitcoin": patch
---

Fix Zcash shielded state (the unified full viewing key) being dropped on every restart.

Restore the `privateInfo` serialization on coin-bitcoin's Zcash chain-adapter (`assignToAccountRaw`/`assignFromAccountRaw`), removed with the legacy chain-adapter. Accounts are decoded at app startup, before the host mirrors the `zcashShielded` flag, so the bitcoin family bridge is always the one that reads a persisted Zcash account back; with no adapter serialization the ufvk was lost on load and then erased on the next save. This is intentionally flag-independent and round-trips the same raw shape the standalone `@ledgerhq/coin-zcash` module writes when the flag is on.
