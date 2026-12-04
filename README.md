# ERP Agents v1

> **These are my earlier agents, built in AI Agent Studio's web designer and exported as JSON.** My current work is built as source code with Claude Code and has full test suites. It's in [enterprise-ai-agents](https://github.com/mitchellkunar-cmd/enterprise-ai-agents), including a newer version of the three-way match agent.

Oracle Fusion AI Agent Studio (AIAS) workflow agents for ERP/SCM, plus the generators and build notes behind them.
Each agent is an importable AIAS export JSON that was built, imported and run against an Oracle Fusion demo pod.

## Agents

| Agent | What it does |
|-------|--------------|
| `three-way-match` | AP invoice to PO to receipt match with tolerance rules, deterministic line-match loop, and human-approval routing. Includes design doc, prompts, schemas, Code-node scripts and eval sets. |
| `po-status-checker` | Looks up purchase order status via Procurement REST |
| `inventory-aging` | Dead-stock advisor for aged on-hand inventory |
| `inventory-reorder-alert` | Reorder-point alerts with email notification |
| `min-max-planning` | Min/max planning assistant |
| `demand-supply-gap` | Demand vs. supply gap analyzer (v1 and v2 generators) |
| `interorg-transfer-optimizer` | Suggests inter-org transfers to balance stock |
| `inventory-adjustment` | Inventory adjustment processor |
| `receiving-discrepancy` | Receiving discrepancy handler |
| `consigned-inventory-monitor` | Consigned inventory monitor |
| `planning-measure-expression` | Copilot that writes Oracle SCP planning measure expressions |
| `claims-numbering` | **Claims Numbering Assistant.** Four workflows that keep two invoice sources from issuing duplicate transaction numbers: audit, number reservation, invoice file load and reconciliation. 23 replay tests, all passing. |
| `templates` | Base export template used as the starting point for generated agents |

`scripts/` holds the REST describe crawler used to confirm real Fusion field names.

## Notes

- Several agents are produced by a `generate.js` script that clones a known-good export and rewrites the nodes. Those scripts read a reference export; adjust the path at the top of each.
- All pod hostnames, recipient emails and credentials were removed. Replace `alerts@example.com` and `your-pod.example.oraclecloud.com` with your own values.
- Companion repos: [`fusion-ai-skills`](https://github.com/mitchellkunar-cmd/fusion-ai-skills) (the Claude Code skills used to build these) and [`ai-agent-builder`](https://github.com/mitchellkunar-cmd/ai-agent-builder) (web app that generates AIAS JSON).
