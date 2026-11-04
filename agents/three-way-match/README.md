# 3-Way Match Workflow Agent — Oracle AIAS

## Overview

Automates the Accounts Payable 3-way match process: **Purchase Order ↔ Receipt ↔ Supplier Invoice**.

The agent ingests a supplier invoice (PDF, email, or manual upload), extracts line-level data, matches it against the PO and receiving receipt in Oracle Fusion, identifies discrepancies, applies tolerance rules, and either auto-approves or routes for human review.

## Business Outcome

- **Touchless invoice processing** for invoices within tolerance
- **Faster exception resolution** with AI-identified root causes
- **Full audit trail** of every match decision
- **Reduced cycle time** from invoice receipt to payment

## Files

| File | Purpose |
|------|---------|
| `workflow-design.md` | Complete workflow architecture, node-by-node configuration |
| `prompts/` | All LLM prompts used in the workflow |
| `schemas/` | JSON schemas for LLM output specs and workflow variables |
| `scripts/` | JavaScript code for Code nodes |
| `eval/` | Evaluation test sets (JSON input → expected output) |
