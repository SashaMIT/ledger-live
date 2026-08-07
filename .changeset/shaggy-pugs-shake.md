---
"@shared/cloud-sync-module": minor
"@shared/cloud-sync": minor
"@ledgerhq/live-wallet": minor
"ledger-live-desktop": minor
"live-mobile": minor
---

Isolate wallet sync module failures instead of failing the whole sync: the aggregator validates each module slice on its own and quarantines a broken one, preserving its raw distant value, while every other module keeps syncing. A quarantine is reported as the module key plus the failure kind only, never the offending data.
