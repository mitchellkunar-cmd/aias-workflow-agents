# Claims Numbering Suite

Four workflows that stop two invoice sources from issuing the same transaction numbers in Receivables. In this case the two sources were claims invoices from an outside system and invoices entered in Fusion.

| Workflow | What it does |
|---|---|
| `claims_numbering_assistant` | Chat entry point. It routes each request to an audit, a number reservation or a file load, and answers questions about numbering. |
| `ar_duplicate_trx_number_audit` | Read-only. Reads every invoice, debit memo and credit memo, finds transaction numbers used by more than one source, and reports the ranges that will collide. |
| `claims_trx_number_controller` | Reserves the next block of claims numbers (`C-` followed by seven digits) above the highest one already in use. Read-only in Receivables. |
| `claims_autoinvoice_load` | Submits a claims invoice file built with the reserved numbers, waits for the transactions to post, and confirms every reserved number was created. Submission stays off until its settings are confirmed. |

Unlike the rest of this repo, these were built as source files with Claude Code and Oracle's AI Studio command-line tool.

- `workflows/`: the workflow source files (`.wf`)
- `businessObjects/`: the Receivables REST resources they call (`.bo`)
- `tests/`: 23 replay test cases
- `test-results/`: the latest run, with all 23 passing
