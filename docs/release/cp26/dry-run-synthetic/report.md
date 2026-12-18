# Geographic backfill dry run: synthetic data (42 invented items)

Counts only. Nothing was changed, no AI was called, and no names are in this report.

| Preset | Eligible | Already set | High-confidence proposals | Ambiguous | Unresolved |
|---|---|---|---|---|---|
| restaurants | 12 | 2 (1 mapped) | 6 | 1 | 3 |
| coffee_beans | 9 | 1 (1 mapped) | 4 | 1 | 3 |
| wines | 11 | 1 (1 mapped) | 7 | 0 | 3 |
| travel | 10 | 1 (1 mapped) | 7 | 0 | 2 |
| **Total** | **42** | **5 (4 mapped)** | **24** | **2** | **11** |

Accounts: 3 with eligible items; 3 would receive proposals.

Estimated AI usage if the ambiguous and unresolved items were later sent for AI suggestions (list prices):

- google/gemini-2.5-flash: 13 requests, ~5,460 input + 520 output tokens ≈ $0.0029
- google/gemini-2.5-flash-lite: 13 requests, ~5,460 input + 520 output tokens ≈ $0.0008

Classifier: cp26-rules-1.
