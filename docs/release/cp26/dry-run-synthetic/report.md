# Geographic backfill dry run: synthetic fixture (tests/fixtures/geoBackfillSynthetic.json)

Counts only. Rules-only classification: no AI enrichment was performed, nothing was changed, and no names are in this report.

| Preset | Eligible | Already set | High-confidence proposals | Ambiguous | Unresolved |
|---|---|---|---|---|---|
| restaurants | 12 | 2 (1 mapped) | 6 | 1 | 3 |
| coffee_beans | 9 | 1 (1 mapped) | 4 | 1 | 3 |
| wines | 11 | 1 (1 mapped) | 7 | 0 | 3 |
| travel | 10 | 1 (1 mapped) | 7 | 0 | 2 |
| **Total** | **42** | **5 (4 mapped)** | **24** | **2** | **11** |

Accounts: 3 with eligible items; 3 would receive proposals.

Hypothetical - NOT performed: estimated AI usage if the ambiguous and unresolved items were ever sent for AI suggestions (needs separate approval; list prices):

- google/gemini-2.5-flash: 13 requests, ~8,060 input + 780 output tokens ≈ $0.0044
- google/gemini-2.5-flash-lite: 13 requests, ~8,060 input + 780 output tokens ≈ $0.0011

Classifier: cp26.1-rules-2.
Snapshot: 2026-12-18T12:00:00.000Z.
