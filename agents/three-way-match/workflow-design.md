# 3-Way Match Workflow Agent — Complete Design (v2)

**Rebuilt:** 2026-03-11 — Incorporates all AIAS knowledge, corrected APIs, Code node compliance.

---

## Key Changes from v1

| # | Issue | Fix |
|---|-------|-----|
| 1 | Separate PO + Receipt BO lookups | Replaced with `purchaseOrderLifeCycleDetails` — single API joins PO + Receipt + Invoice |
| 2 | `Receiving Receipts` BO doesn't exist in Procurement API | Eliminated — lifecycle details includes receipt data |
| 3 | `function withinTolerance()` in Code node | Inlined as direct logic — function declarations NOT allowed |
| 4 | Human Approval used `$output.decision` | Fixed to `$actionPerformed` (APPROVE/REJECT/REQUEST_CHANGES) |
| 5 | PO API is read-only for create/edit | BO references corrected to read-only operations only |
| 6 | Code node can't modify variables | Restructured — Code returns values, Set Variables stores them |

---

## 1. Agent Team Configuration

| Field | Value |
|-------|-------|
| **Name** | `AP 3-Way Match Agent` |
| **Family** | FIN |
| **Product** | Payables |
| **Type** | Workflow |
| **Triggers** | Email (AP inbox), Webhook (REST entry point) |
| **Error Handling** | Email → AP Manager |

### Workflow Variables

| Variable | Type | Purpose |
|----------|------|---------|
| `MatchStatus` | String | Overall: `MATCHED`, `PARTIAL_MATCH`, `MISMATCH`, `NO_PO_FOUND`, `NO_RECEIPT_FOUND` |
| `TolerancePercent` | Number | Configurable tolerance (default: 2%) |
| `ToleranceAmount` | Number | Configurable absolute tolerance (default: $100) |

### Security (Roles)

- `Accounts Payable Specialist`
- `Accounts Payable Manager`
- `Accounts Payable Supervisor`

---

## 2. Workflow Architecture

```
START (Invoice via Email/Webhook/Chat)
  │
  ▼
[1. If Condition] Trigger Source?
  ├── Email → [1a. Code] Extract attachment content from email trigger
  └── Chat/Webhook → continue (input already available)
  │
  ▼
[2. Document Processor] Extract Invoice Data
  │
  ▼
[3. LLM] Validate & Normalize Invoice Data
  │
  ▼
[4. Code] Build Lifecycle Lookup Query
  │
  ▼
[5. BO Function] Fetch PO Lifecycle Details (PO + Receipt + Invoice in one call)
  │
  ▼
[6. If Condition] PO Found?
  ├── No → [6a. Set Variables] MatchStatus = NO_PO_FOUND
  │          ▼
  │        [6b. Send Email] Notify AP — No PO Found
  │          ▼
  │        [6c. Return] Exit with NO_PO_FOUND
  │
  └── Yes → [7. Code] Extract & Normalize Lifecycle Data (PO lines + Receipt lines)
              │
              ▼
            [8. If Condition] Receipt Found?
              ├── No → [8a. Set Variables] MatchStatus = NO_RECEIPT_FOUND
              │          ▼
              │        [8b. Send Email] Notify AP + Receiving
              │          ▼
              │        [8c. Return] Exit with NO_RECEIPT_FOUND
              │
              └── Yes → [9. Code] Perform 3-Way Line Match
                          │
                          ▼
                        [10. LLM] Analyze Discrepancies & Recommend Action
                          │
                          ▼
                        [11. Switch] Match Outcome
                          ├── MATCHED ──→ [11a. Send Email] Auto-Approved
                          │
                          ├── PARTIAL_MATCH ──→ [11b. LLM] Exception Summary
                          │     ▼
                          │   [11c. Human Approval] AP Manager Review
                          │     ▼
                          │   [11d. If Condition] Approved?
                          │     ├── Yes → [11e. Send Email] Approved After Review
                          │     └── No  → [11f. Send Email] Rejected
                          │
                          └── MISMATCH ──→ [11g. LLM] Mismatch Report
                                ▼
                              [11h. Send Email] Mismatch Alert to AP + Procurement
                          │
                          ▼ ◄─────────────────────────────────────
                        [12. Set Variables] Store Final Status
                          │
                          ▼
                        [13. Return] Final Output
```

---

## 3. Node-by-Node Configuration

### Node 1: If Condition — Trigger Source

| Field | Value |
|-------|-------|
| **Node Type** | If Condition |
| **Name** | `Check Trigger Source` |
| **Code** | `CHECKTRIGGERSOURCE` |
| **Condition** | `{{$context.$triggers.EMAIL}}` |

**True branch (Email):** Node 1a extracts attachment content.
**False branch (Chat/Webhook):** Proceeds directly to Document Processor.

#### Node 1a: Code — Extract Email Attachment

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | `Extract Email Attachment` |
| **Code** | `EXTRACTEMAILATTACHMENT` |
| **Return Type** | Object |

```javascript
// Access email trigger data using null-safe chaining
let emailInput = $context.$triggers?.EMAIL?.$input;
let subject = emailInput?.subject ?? "No subject";
let sender = emailInput?.headers?.["return-path"]?.[0] ?? "Unknown";
let attachments = emailInput?.attachments ?? [];
let invoiceContent = attachments.length > 0 ? attachments[0].context : null;

return {
    source: "EMAIL",
    subject: subject,
    sender: sender,
    hasAttachment: attachments.length > 0,
    attachmentContent: invoiceContent
};
```

---

### Node 2: Document Processor — Extract Invoice Data

| Field | Value |
|-------|-------|
| **Node Type** | Document Processor |
| **Name** | `Extract Invoice Data` |
| **Code** | `EXTRACT_INVOICE_DATA` (auto) |
| **Family** | `FIN` |
| **Product** | `Financial Common` |
| **Business Object** | `Doc IO Unstructured Document Recognition` |
| **Function** | `unstructuredRecognition` |
| **Error Handler** | *(optional — set to email AP Manager on failure)* |

---

### Node 3: LLM — Validate & Normalize Invoice Data

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | `Validate and Normalize Invoice` |
| **Code** | `VALIDATENORMALIZEINVOICE` |

**Prompt:** See `prompts/validate-normalize-invoice.md`

**Output Specification:** See `schemas/invoice-data.json`

---

### Node 4: Code — Build Lifecycle Lookup Query

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | `Build Lifecycle Lookup` |
| **Code** | `BUILDLIFECYCLELOOKUP` |
| **Return Type** | Object |

**Script:** See `scripts/build-po-lookup.js`

---

### Node 5: BO Function — Fetch PO Lifecycle Details

| Field | Value |
|-------|-------|
| **Node Type** | Business Object Function |
| **Name** | `Fetch PO Lifecycle Details` |
| **Code** | `FETCHPOLIFECYCLEDETAILS` |
| **Family** | PRC |
| **Product** | Purchasing |
| **Business Object** | `Purchase Order Lifecycle Details` |
| **Function** | `get_purchaseOrderLifeCycleDetails` (Get life cycle details for one purchase order) |
| **Resource Path** | `/fscmRestApi/resources/{version}/purchaseOrderLifeCycleDetails` |
| **Auto-Generated Code** | `ORA_PRC_PURCHASING_FETCHPOLIFECYCLEDETAILS` |
| **Error Handler** | Node 6 (PO Found check handles null gracefully) |

**Query Parameters:**
- `q` = `PONumber='{{$context.$nodes.BUILDLIFECYCLELOOKUP.$output.result.poNumber}}'`
- `expand` = `purchaseOrderLineLifeCycleDetails` (includes PO lines with receipt + invoice data per line)

**Returns:** Single resource joining:
- PO header (PONumber, Supplier, BU, Currency, Status)
- PO lines with: OrderedQty, UnitPrice, Amount
- Receipt data per line: ReceivedQty, AcceptedQty, RejectedQty
- Invoice data per line: InvoicedQty, InvoicedAmount

> **Why this is better:** One API call replaces what was previously 2-3 calls (PO + Receipts + existing Invoices). The `purchaseOrderLifeCycleDetails` resource is read-only and purpose-built for this use case.

---

### Node 6: If Condition — PO Found?

| Field | Value |
|-------|-------|
| **Node Type** | If Condition |
| **Name** | `PO Found` |
| **Code** | `POFOUND` |
| **Condition** | `{{$context.$nodes.FETCHPOLIFECYCLEDETAILS.$output.items[0]}} != null` |

#### No Branch:

**Node 6a: Set Variables** — `MatchStatus` = `NO_PO_FOUND`

**Node 6b: Send Email** — Notify AP Team
- **Subject:** `3-Way Match Failed — No PO Found for Invoice {{$context.$nodes.VALIDATENORMALIZEINVOICE.$output.InvoiceNumber}}`
- **Body:** Invoice details + "No matching Purchase Order found. Please verify the PO number and resubmit."

**Node 6c: Return** — Return Value: `NO_PO_FOUND` (literal string, NOT the node code)

---

### Node 7: Code — Extract & Normalize Lifecycle Data

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | `Extract Lifecycle Data` |
| **Code** | `EXTRACTLIFECYCLEDATA` |
| **Return Type** | Object |

**Script:** See `scripts/extract-po-details.js` (rebuilt for lifecycle details response)

---

### Node 8: If Condition — Receipt Found?

| Field | Value |
|-------|-------|
| **Node Type** | If Condition |
| **Name** | `Receipt Found` |
| **Code** | `RECEIPTFOUND` |
| **Condition** | `{{$context.$nodes.EXTRACTLIFECYCLEDATA.$output.result.hasReceipts}} == true` |

#### No Branch:

**Node 8a: Set Variables** — `MatchStatus` = `NO_RECEIPT_FOUND`

**Node 8b: Send Email** — Notify AP + Receiving
- **Subject:** `3-Way Match Incomplete — No Receipt for PO {{$context.$nodes.EXTRACTLIFECYCLEDATA.$output.result.poNumber}}, Invoice {{$context.$nodes.VALIDATENORMALIZEINVOICE.$output.InvoiceNumber}}`

**Node 8c: Return** — Return Value: `NO_RECEIPT_FOUND` (literal string, NOT the node code)

---

### Node 9: Code — Perform 3-Way Line Match

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | `Perform Three Way Match` |
| **Code** | `PERFORMTHREEWAYMATCH` |
| **Return Type** | Object |

**Script:** See `scripts/three-way-match.js` (rebuilt — no function declarations, compliant)

---

### Node 10: LLM — Analyze Discrepancies & Recommend

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | `Analyze Discrepancies` |
| **Code** | `ANALYZEDISCREPANCIES` |

**Prompt:** See `prompts/analyze-discrepancies.md`

**Output Specification:** See `schemas/match-analysis.json`

---

### Node 11: Switch — Match Outcome

| Field | Value |
|-------|-------|
| **Node Type** | Switch |
| **Name** | `Match Outcome` |
| **Code** | `MATCHOUTCOME` |
| **Case Expression** | `{{$context.$nodes.ANALYZEDISCREPANCIES.$output.MatchStatus}}` |
| **Cases** | `MATCHED`, `PARTIAL_MATCH`, `MISMATCH` |

---

#### MATCHED Branch

**Node 11a: Send Email — Auto-Approved**
- **To:** AP Specialist, Supplier (if configured)
- **Subject:** `Invoice {{$context.$nodes.VALIDATENORMALIZEINVOICE.$output.InvoiceNumber}} Auto-Approved — 3-Way Match Passed`
- **Body:** Match summary, PO ref, total amount

> **Note:** Removed the "Validate Invoice in Fusion" BO node. Invoice validation/creation is a separate downstream process. This workflow's job is to perform the match and route the decision. Creating invoices programmatically requires the `invoices` API (Payables), which is a separate BO.

---

#### PARTIAL_MATCH Branch

**Node 11b: LLM — Generate Exception Summary**

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | `Generate Exception Summary` |
| **Code** | `GENERATEEXCEPTIONSUMMARY` |

**Prompt:** See `prompts/exception-summary.md`

**Node 11c: Human Approval — AP Manager Review**

| Field | Value |
|-------|-------|
| **Node Type** | Human Approval |
| **Name** | `AP Manager Review` |
| **Code** | `APMANAGERREVIEW` |
| **Assignee** | AP Manager (role-based) |
| **Instructions** | `{{$context.$nodes.GENERATEEXCEPTIONSUMMARY.$output}}` |

**Node 11d: If Condition — Approved?**

| Field | Value |
|-------|-------|
| **Condition** | `{{$context.$nodes.APMANAGERREVIEW.$actionPerformed}} == "APPROVE"` |

> **Fixed:** Uses `$actionPerformed` (returns APPROVE/REJECT/REQUEST_CHANGES), NOT `$output.decision`.

**Context variables available after Human Approval:**
- `$context.$nodes.APMANAGERREVIEW.$actionPerformed` — APPROVE / REJECT / REQUEST_CHANGES
- `$context.$nodes.APMANAGERREVIEW.$feedbackReceived` — message from reviewer
- `$context.$nodes.APMANAGERREVIEW.$iterationsPerformed` — times invoked before final action

- **Yes →** Node 11e: Send Email (Approved after review, include reviewer feedback)
- **No →** Node 11f: Send Email (Rejected, include rejection reason from `$feedbackReceived`)

---

#### MISMATCH Branch

**Node 11g: LLM — Generate Mismatch Report**

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | `Generate Mismatch Report` |
| **Code** | `GENERATEMISMATCHREPORT` |

**Prompt:** See `prompts/mismatch-report.md`

**Node 11h: Send Email — Mismatch Alert**
- **To:** AP Manager, Procurement Buyer, Supplier Contact
- **Subject:** `HOLD: Invoice {{$context.$nodes.VALIDATENORMALIZEINVOICE.$output.InvoiceNumber}} — 3-Way Match Failed`

---

### Node 12: Set Variables — Store Final Status

| Field | Value |
|-------|-------|
| **Node Type** | Set Variables |
| **Name** | `Store Final Status` |
| **Code** | `STOREFINALSTATUS` |
| **Variable** | `MatchStatus` = `{{$context.$nodes.ANALYZEDISCREPANCIES.$output.MatchStatus}}` |

---

### Node 13: Return — Final Output

| Field | Value |
|-------|-------|
| **Node Type** | Return |
| **Name** | `Return Match Result` |
| **Code** | `RETURNMATCHRESULT` |

**Output Schema:** See `schemas/workflow-output.json`

---

## 4. Design Patterns Used

| Pattern | Where Applied |
|---------|---------------|
| **Dual-Trigger** | Email trigger check first, fallback to Chat/Webhook |
| **Chaining** | Extract → Normalize → Lookup → Match → Decide |
| **Switch Routing** | Route by match outcome: MATCHED / PARTIAL_MATCH / MISMATCH |
| **Self-Correction** | LLM corrects OCR artifacts during normalization |
| **Human-in-the-Loop** | AP Manager review for partial matches |
| **Document Processing Pipeline** | Ingest → Extract → Normalize → Process → Transact |

## 5. Exception Handling

| Exception | How Handled |
|-----------|-------------|
| No PO number on invoice | LLM attempts to infer from supplier + items; if not found → NO_PO_FOUND exit |
| PO not found in Fusion | Early exit with email notification to AP |
| Goods not received | Early exit, notify Receiving |
| Quantity over-delivery | Flag as PARTIAL_MATCH, include % over in exception summary |
| Price variance | Flag as PARTIAL_MATCH or MISMATCH based on tolerance |
| Currency mismatch | Flag as MISMATCH, require manual review |
| Document Processor failure | Error handling tab → email AP Manager with raw document attached |

## 6. Tolerance Rules

| Check | Tolerance | Behavior |
|-------|-----------|----------|
| **Quantity** | ±2% or ±1 unit (whichever is greater) | Within = MATCHED |
| **Unit Price** | ±2% or ±$0.50 | Within = MATCHED |
| **Line Amount** | ±$100 | Within = MATCHED |
| **Total Amount** | ±$100 or ±1% | Within = MATCHED |
| **Any check outside tolerance** | — | PARTIAL_MATCH (review) |
| **Multiple checks outside tolerance** | — | MISMATCH (hold) |

## 7. API Reference

| Resource | Path | Use |
|----------|------|-----|
| `purchaseOrderLifeCycleDetails` | `/fscmRestApi/resources/11.13.18.05/purchaseOrderLifeCycleDetails` | Single call: PO + Receipt + Invoice data per line |
| `purchaseOrders` | `/fscmRestApi/resources/11.13.18.05/purchaseOrders` | Read-only PO details (fallback) |
| `suppliers` | `/fscmRestApi/resources/11.13.18.05/suppliers` | Supplier lookup |
| `invoices` | `/fscmRestApi/resources/11.13.18.05/invoices` | Payables invoice creation (separate process) |
