# AP 3-Way Match Workflow Agent — Complete Build Guide (v3)

**Date:** 2026-03-16
**Status:** Battle-tested — every step validated in live AIAS environment
**Lessons:** Incorporates all AIAS Code node restrictions, runtime quirks, BO parameter binding, save-time validation rules, and node dependency requirements discovered during hands-on build.

---

## Critical AIAS Rules (Read Before Building)

### Code Node Rules
- **ALL scripts must be a single line** (semicolons between statements)
- **NEVER use:** `if`/`else`, `for`, `while`, `function`, `=>`, `parseFloat()`, `console.log`
- **NEVER use:** multi-line `return { key: value }` — causes runtime "Invalid return statement"
- **ALWAYS use this pattern:** `let result = {}; result.key = value; return result;`
- **Parentheses in ternaries** sometimes blocked at save — split into separate `let` statements
- **`&&` in ternary conditions** sometimes blocked — use separate variables instead
- **Code node `$output.result`** may serialize as a STRING, not an object — downstream nodes cannot reliably access `.property` on it. Read from the **original source** instead.

### Save-Time Validation Rules
- **Branching nodes** (If Condition, Switch) require at least one downstream node connected before save
- **LLM prompts** validate node code references at save time — cannot reference nodes that don't exist yet. Use placeholder prompts, build all nodes, then update prompts.
- **LLM prompts** have a character length limit — keep prompts short and concise
- **Switch node** requires all case value rows filled before save
- **If Condition nodes** are unreliable — use Code node (return string) + Switch node as workaround

### BO Function Parameter Rules
- Parameter values work **WITHOUT `{{ }}` braces** — just use `$context.$nodes...` directly
- `q` parameter filter requires **single quotes** around values: `OrderNumber='US165248'`
- To bind `q` parameter, include it in the **resource path**: `?q={q}&fields=Field1,Field2`

### Node Code References
- Auto-generated codes include connecting words: "Validate and Normalize Invoice" → `VALIDATE_AND_NORMALIZE_INVOICE`
- **Always verify** the actual auto-generated code before referencing in expressions
- Typos in auto-codes are permanent — match them exactly (e.g., `ANALYZE_DISCEPANCIES` not `ANALYZE_DISCREPANCIES`)

### Human Approval Node
- Required fields: Channel (Chat/Email), Enable feedback, Maximum Iterations (required number)
- Context variables after: `$actionPerformed` (APPROVE/REJECT/REQUEST_CHANGES), `$feedbackReceived`, `$iterationsPerformed`
- Use Code+Switch pattern after Human Approval to route on decision (not If Condition)

### General
- **Nodes cannot be rearranged** after creation — plan sequence carefully
- **Multiple Return nodes** are allowed in a workflow
- **Terminal nodes** (Send Email at end of branch) don't require a Return node — workflow just ends
- **Save after every node** — don't batch multiple nodes before saving

---

## Prerequisites

### Business Objects to Register (Business Objects tab)

#### BO 1: Lookup PO Header
| Field | Value |
|-------|-------|
| **Family** | PRC |
| **Product** | Purchasing |
| **Name** | Lookup PO Header |
| **Resource Type** | Monolith resource |

**Function/Scenario:**
| Field | Value |
|-------|-------|
| **Name** | getall_purchaseOrders |
| **Operation Type** | HTTP GET |
| **Resource Path** | `/fscmRestApi/resources/11.13.18.05/purchaseOrders?q={q}&fields=POHeaderId,OrderNumber` |

**Parameters:**
| Name | Data Type | Is Parameter | Description |
|------|-----------|-------------|-------------|
| q | string | true | Query filter to search purchase orders by OrderNumber |

**Fields (Add Field from Specification or manually):**
| Name | Data Type | Is Parameter |
|------|-----------|-------------|
| OrderNumber | string | false |
| POHeaderId | integer | false |

Save and publish the BO.

#### BO 2: PO Lifecycle Details
| Field | Value |
|-------|-------|
| **Family** | PRC |
| **Product** | Purchasing |
| **Name** | Purchase Order Lifecycle Details |
| **Resource Type** | Monolith resource |

**Function/Scenario:**
| Field | Value |
|-------|-------|
| **Name** | get_purchaseOrderLifeCycleDetails |
| **Operation Type** | HTTP GET |
| **Resource Path** | `/fscmRestApi/resources/11.13.18.05/purchaseOrderLifeCycleDetails/{purchaseOrderLifeCycleDetails_Id}` |

**Parameters:**
| Name | Data Type | Is Parameter | Description |
|------|-----------|-------------|-------------|
| purchaseOrderLifeCycleDetails_Id | integer | true | POHeaderId of the purchase order |

**Fields (Add from Specification):** Select all available fields including OrderNumber, OrderedAmount, DeliveredAmount, InReceivingAmount, InTransitAmount, PaidAmount, UnpaidAmount, CurrencyCode.

Save and publish the BO.

---

## Agent Team Setup

| Field | Value |
|-------|-------|
| **Name** | AP 3-Way Match Agent |
| **Family** | FIN |
| **Product** | Payables |
| **Type** | Workflow |
| **LLM Tab** | Select provider (e.g., OCI GenAI or BYOL) |
| **Security Tab** | Accounts Payable Specialist, AP Manager, AP Supervisor |
| **Error Handling Tab** | Error notification email → AP Manager |

### Workflow Variables

| Variable | Type | Default | Purpose |
|----------|------|---------|---------|
| MatchStatus | String | *(empty)* | Overall match result |
| TolerancePercent | Number | 2 | Configurable % tolerance |
| ToleranceAmount | Number | 100 | Configurable $ tolerance |

Save the agent team. Open the workflow canvas.

---

## Node-by-Node Build (Exact Order)

> **IMPORTANT:** Build nodes in this exact order. Save after each node. Use placeholder prompts for LLM nodes, then update prompts after all nodes exist.

---

### Node 1: Code — Extract Email Attachment

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Extract Email Attachment |
| **Auto Code** | `EXTRACT_EMAIL_ATTACHMENT` |
| **Return Type** | Object |

**Script (paste as single line):**
```
let result = {}; result.source = "EMAIL"; result.subject = "No subject"; result.hasAttachment = false; result.attachmentContent = null; return result;
```

**Save.**

---

### Node 2: LLM — Validate and Normalize Invoice

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | Validate and Normalize Invoice |
| **Auto Code** | `VALIDATE_AND_NORMALIZE_INVOICE` |

**Prompt:**
```
Validate and normalize the invoice data. Input: {{$context.$system.$inputMessage}}. Return JSON matching the output specification.
```

**Output Specification:**
```json
{"type":"object","properties":{"InvoiceNumber":{"type":"string"},"InvoiceDate":{"type":"string"},"SupplierName":{"type":"string"},"PONumber":{"type":"string"},"Currency":{"type":"string"},"TotalAmount":{"type":"number"},"Lines":{"type":"array","items":{"type":"object","properties":{"LineNumber":{"type":"number"},"Description":{"type":"string"},"Quantity":{"type":"number"},"UnitPrice":{"type":"number"},"Amount":{"type":"number"}}}}}}
```

**Save.** If save fails with just the prompt, add output spec first, then try again. If prompt is too long, shorten it.

---

### Node 3: Code — Build Lifecycle Lookup

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Build Lifecycle Lookup |
| **Auto Code** | `BUILD_LIFECYCLE_LOOKUP` |
| **Return Type** | Object |

**Script (paste as single line):**
```
let invoice = $context.$nodes.VALIDATE_AND_NORMALIZE_INVOICE.$output; let po = invoice.PONumber; let supplier = invoice.SupplierName; let result = {}; result.poNumber = po ? po : null; result.supplierName = supplier ? supplier : null; result.lookupStrategy = po ? "DIRECT_PO_NUMBER" : "SUPPLIER_AMOUNT_SEARCH"; result.queryString = po ? "OrderNumber='" + po + "'" : null; return result;
```

> **KEY:** The `"OrderNumber='" + po + "'"` wraps the PO number in single quotes — required by Oracle REST API finder syntax.

**Save.**

---

### Node 4: BO Function — Lookup PO Header ID

| Field | Value |
|-------|-------|
| **Node Type** | Business Object Function |
| **Name** | Lookup PO Header ID |
| **Auto Code** | `LOOKUP_PO_HEADER_ID` |
| **Family** | PRC |
| **Product** | Purchasing |
| **Business Object** | Lookup PO Header (the one you registered) |
| **Function** | getall_purchaseOrders |

**Parameter Value:**
| Parameter | Value (NO braces) |
|-----------|-------------------|
| q | `$context.$nodes.BUILD_LIFECYCLE_LOOKUP.$output.result.queryString` |

**Save.**

---

### Node 5: Code — Extract PO Header ID

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Extract PO Header ID |
| **Auto Code** | `EXTRACT_PO_HEADER_ID` |
| **Return Type** | Number |

**Script:**
```
let lookup = $context.$nodes.LOOKUP_PO_HEADER_ID.$output; let headerId = lookup.items[0].POHeaderId; return headerId;
```

**Save.**

---

### Node 6: BO Function — Fetch PO Lifecycle Details

| Field | Value |
|-------|-------|
| **Node Type** | Business Object Function |
| **Name** | Fetch PO Lifecycle Details |
| **Auto Code** | `FETCH_PO_LIFECYCLE_DETAILS` |
| **Family** | PRC |
| **Product** | Purchasing |
| **Business Object** | Purchase Order Lifecycle Details |
| **Function** | get_purchaseOrderLifeCycleDetails |

**Parameter Value:**
| Parameter | Value (NO braces) |
|-----------|-------------------|
| purchaseOrderLifeCycleDetails_Id | `$context.$nodes.EXTRACT_PO_HEADER_ID.$output.result` |

**Save.**

---

### Node 7: Code — Check PO Result

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Check PO Result |
| **Auto Code** | `CHECK_PO_RESULT` |
| **Return Type** | String |

**Script:**
```
let output = $context.$nodes.LOOKUP_PO_HEADER_ID.$output; let items = output ? output.items : null; return items ? "FOUND" : "NOT_FOUND";
```

**Save.**

---

### Node 8: Switch — PO Found Check

| Field | Value |
|-------|-------|
| **Node Type** | Switch |
| **Name** | PO Found Check |
| **Auto Code** | `PO_FOUND_CHECK` |
| **Case Expression** | `{{$context.$nodes.CHECK_PO_RESULT.$output.result}}` |
| **Case Values** | `FOUND`, `NOT_FOUND` |

> **IMPORTANT:** You must connect at least one downstream node to each case BEFORE saving. Build the downstream nodes first (even empty Return nodes), connect them, then save.

**NOT_FOUND branch → Return Node:**

| Field | Value |
|-------|-------|
| **Node Type** | Return |
| **Name** | Return No PO |
| **Return Value** | `NO_PO_FOUND` (literal string) |

Connect NOT_FOUND → Return No PO. Connect FOUND → next node (Extract Lifecycle Data).

**Save.**

---

### Node 9: Code — Extract Lifecycle Data

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Extract Lifecycle Data |
| **Auto Code** | `EXTRACT_LIFECYCLE_DATA` |
| **Return Type** | Object |

**Script (paste as single line):**
```
let header = $context.$nodes.FETCH_PO_LIFECYCLE_DETAILS.$output; let delivered = header.DeliveredAmount; let inReceiving = header.InReceivingAmount; let hasRec = delivered ? true : false; let hasRec2 = inReceiving ? true : false; let result = {}; result.poNumber = header.OrderNumber; result.poId = header.POHeaderId; result.currency = header.CurrencyCode; result.orderedAmount = header.OrderedAmount || 0; result.paidAmount = header.PaidAmount || 0; result.unpaidAmount = header.UnpaidAmount || 0; result.hasReceipts = hasRec ? true : hasRec2; result.totalAmount = header.OrderedAmount || 0; result.lines = []; return result;
```

> **KEY:** `hasReceipts` checks BOTH `DeliveredAmount` and `InReceivingAmount` — goods may be in receiving but not yet delivered. Uses separate `let` variables because `&&` and parenthesized ternaries fail save validation.

**Save.**

---

### Node 10: Code — Check Receipt Result

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Check Receipt Result |
| **Auto Code** | `CHECK_RECEIPT_RESULT` |
| **Return Type** | String |

**Script (paste as single line):**
```
let header = $context.$nodes.FETCH_PO_LIFECYCLE_DETAILS.$output; let delivered = header.DeliveredAmount; let inReceiving = header.InReceivingAmount; let hasRec = delivered ? "HAS_RECEIPT" : "NO_RECEIPT"; let hasRec2 = inReceiving ? "HAS_RECEIPT" : "NO_RECEIPT"; let finalResult = hasRec === "HAS_RECEIPT" ? hasRec : hasRec2; return finalResult;
```

> **KEY:** Reads from `FETCH_PO_LIFECYCLE_DETAILS.$output` directly — NOT from `EXTRACT_LIFECYCLE_DATA.$output.result` because Code node output serializes as a string, making `.hasReceipts` inaccessible.

**Save.**

---

### Node 11: Switch — Receipt Found Check

| Field | Value |
|-------|-------|
| **Node Type** | Switch |
| **Name** | Receipt Found Check |
| **Auto Code** | `RECEIPT_FOUND_CHECK` |
| **Case Expression** | `{{$context.$nodes.CHECK_RECEIPT_RESULT.$output.result}}` |
| **Case Values** | `HAS_RECEIPT`, `NO_RECEIPT` |

**NO_RECEIPT branch → Return Node:**

| Field | Value |
|-------|-------|
| **Node Type** | Return |
| **Name** | Return No Receipt |
| **Return Value** | `NO_RECEIPT_FOUND` (literal string) |

Connect NO_RECEIPT → Return No Receipt. Connect HAS_RECEIPT → next node.

**Save.**

---

### Node 12: Code — Perform Three Way Match

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Perform Three Way Match |
| **Auto Code** | `PERFORM_THREE_WAY_MATCH` |
| **Return Type** | Object |

**Script (paste as single line):**
```
let invoice = $context.$nodes.VALIDATE_AND_NORMALIZE_INVOICE.$output; let lifecycle = $context.$nodes.EXTRACT_LIFECYCLE_DATA.$output.result; let result = {}; result.invoice = invoice; result.poData = lifecycle; result.tolerancePct = $context.$variables.TolerancePercent || 2; result.toleranceAmt = $context.$variables.ToleranceAmount || 100; return result;
```

> **NOTE:** This passes raw data to the LLM — the LLM does the actual comparison and classification. We cannot do line-by-line matching in a Code node because `for` loops and `if` blocks are not allowed.

**Save.**

---

### Node 13: LLM — Analyze Discrepancies

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | Analyze Discrepancies |
| **Auto Code** | *(verify actual auto-code — may have typo like `ANALYZE_DISCEPANCIES`)* |

**Prompt:**
```
You are an AP matching analyst. Analyze the 3-way match results and classify the outcome. Invoice: {{$context.$nodes.VALIDATE_AND_NORMALIZE_INVOICE.$output}}. PO Data: {{$context.$nodes.EXTRACT_LIFECYCLE_DATA.$output.result}}. Match Data: {{$context.$nodes.PERFORM_THREE_WAY_MATCH.$output.result}}. Classify as MATCHED, PARTIAL_MATCH, or MISMATCH. Return JSON matching the output specification.
```

**Output Specification:**
```json
{"type":"object","properties":{"MatchStatus":{"type":"string"},"OverallConfidence":{"type":"number"},"TotalVarianceAmount":{"type":"number"},"TotalVariancePercent":{"type":"number"},"RecommendedAction":{"type":"string"},"ReviewAssignee":{"type":"string"},"Summary":{"type":"string"}}}
```

**Save.** Note the actual auto-generated code — you'll need it for the Switch node.

---

### Node 14: Switch — Match Outcome

| Field | Value |
|-------|-------|
| **Node Type** | Switch |
| **Name** | Match Outcome |
| **Auto Code** | `MATCH_OUTCOME` |
| **Case Expression** | `{{$context.$nodes.<ACTUAL_ANALYZE_CODE>.$output.MatchStatus}}` |
| **Case Values** | `MATCHED`, `PARTIAL_MATCH`, `MISMATCH` |

> **CRITICAL:** Replace `<ACTUAL_ANALYZE_CODE>` with the exact auto-generated code from Node 13. Verify it — don't assume the spelling.

Before saving, you need downstream nodes connected to each case. Build them next.

---

### Node 15: Send Email — Auto-Approved (MATCHED branch)

| Field | Value |
|-------|-------|
| **Node Type** | Send Email |
| **Name** | Notify Auto Approved |
| **To** | `alerts@example.com` (or dynamic) |
| **Subject** | `Invoice Auto-Approved — 3-Way Match Passed` |
| **Body** | `3-Way match passed. Invoice approved for payment processing.` |

Connect MATCHED → Notify Auto Approved.

**Save.**

---

### Node 16: LLM — Generate Exception Summary (PARTIAL_MATCH branch)

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | Generate Exception Summary |
| **Auto Code** | `GENERATE_EXCEPTION_SUMMARY` |

**Prompt (use actual Analyze Discrepancies code):**
```
Generate an exception summary for AP Manager review. Match Analysis: {{$context.$nodes.<ACTUAL_ANALYZE_CODE>.$output}}. Invoice: {{$context.$nodes.VALIDATE_AND_NORMALIZE_INVOICE.$output}}. Summarize discrepancies and recommend action.
```

Connect PARTIAL_MATCH → Generate Exception Summary.

**Save.**

---

### Node 17: Human Approval — AP Manager Review

| Field | Value |
|-------|-------|
| **Node Type** | Human Approval |
| **Name** | AP Manager Review |
| **Auto Code** | `AP_MANAGER_REVIEW` |
| **Channel** | Chat |
| **Enable feedback** | On |
| **Maximum Iterations** | 3 |
| **Request Change Message** | `Please review the invoice exception summary and approve, reject, or request changes.` |
| **Message Template** | `Review the exception details and take action.` |
| **Max Iterations Message** | `Maximum review iterations reached. Escalating to AP Supervisor.` |

Connect Generate Exception Summary → AP Manager Review.

**Save.**

---

### Node 18: Code — Check Approval Decision

| Field | Value |
|-------|-------|
| **Node Type** | Code |
| **Name** | Check Approval Decision |
| **Auto Code** | `CHECK_APPROVAL_DECISION` |
| **Return Type** | String |

**Script:**
```
let action = $context.$nodes.AP_MANAGER_REVIEW.$actionPerformed; return action ? action : "REJECT";
```

Connect AP Manager Review → Check Approval Decision.

**Save.**

---

### Node 19: Switch — Approval Outcome

| Field | Value |
|-------|-------|
| **Node Type** | Switch |
| **Name** | Approval Outcome |
| **Case Expression** | `{{$context.$nodes.CHECK_APPROVAL_DECISION.$output.result}}` |
| **Case Values** | `APPROVE`, `REJECT` |

Before saving, build the downstream email nodes and connect them.

---

### Node 20: Send Email — Approved After Review (APPROVE branch)

| Field | Value |
|-------|-------|
| **Node Type** | Send Email |
| **Name** | Notify Approved |
| **To** | `alerts@example.com` |
| **Subject** | `Invoice Approved After Review` |
| **Body** | `Invoice has been approved by AP Manager after review.` |

Connect APPROVE → Notify Approved.

---

### Node 21: Send Email — Rejected (REJECT branch)

| Field | Value |
|-------|-------|
| **Node Type** | Send Email |
| **Name** | Notify Rejected |
| **To** | `alerts@example.com` |
| **Subject** | `Invoice Rejected` |
| **Body** | `Invoice has been rejected by AP Manager.` |

Connect REJECT → Notify Rejected.

**Save the Switch + both emails.**

---

### Node 22: LLM — Generate Mismatch Report (MISMATCH branch)

| Field | Value |
|-------|-------|
| **Node Type** | LLM |
| **Name** | Generate Mismatch Report |
| **Auto Code** | `GENERATE_MISMATCH_REPORT` |

**Prompt (use actual Analyze Discrepancies code):**
```
Generate a formal mismatch report. Match Analysis: {{$context.$nodes.<ACTUAL_ANALYZE_CODE>.$output}}. Invoice: {{$context.$nodes.VALIDATE_AND_NORMALIZE_INVOICE.$output}}. Include discrepancy details and action items by team. Return as formatted text.
```

Connect MISMATCH → Generate Mismatch Report.

**Save.**

---

### Node 23: Send Email — Mismatch Alert

| Field | Value |
|-------|-------|
| **Node Type** | Send Email |
| **Name** | Notify Mismatch |
| **To** | `alerts@example.com` |
| **Subject** | `HOLD: Invoice — 3-Way Match Failed` |
| **Body** | `3-Way match failed. Invoice is on hold pending resolution.` |

Connect Generate Mismatch Report → Notify Mismatch.

**Save.**

---

### Node 24: Return — Final Result

| Field | Value |
|-------|-------|
| **Node Type** | Return |
| **Name** | Return Match Result |
| **Return Value** | `{{$context.$nodes.<ACTUAL_ANALYZE_CODE>.$output.MatchStatus}}` |

Connect all three terminal email nodes (Notify Auto Approved, Notify Approved/Rejected, Notify Mismatch) → Return Match Result.

> **NOTE:** If you can't connect all branches to a single Return, add separate Return nodes per branch — multiple Return nodes are allowed.

**Save.**

---

## Final Prompt Updates

After all nodes exist, go back and update any LLM prompts that reference node codes. Verify each `$context.$nodes.<CODE>` matches the **actual auto-generated code** (open each node and check the Code field).

---

## Workflow Connection Summary

```
START
  │
  ▼
[1] Extract Email Attachment (Code)
  │
  ▼
[2] Validate and Normalize Invoice (LLM)
  │
  ▼
[3] Build Lifecycle Lookup (Code)
  │
  ▼
[4] Lookup PO Header ID (BO Function)
  │
  ▼
[5] Extract PO Header ID (Code)
  │
  ▼
[6] Fetch PO Lifecycle Details (BO Function)
  │
  ▼
[7] Check PO Result (Code)
  │
  ▼
[8] PO Found Check (Switch)
  ├── NOT_FOUND → Return No PO (Return) → END
  └── FOUND ↓
             │
             ▼
           [9] Extract Lifecycle Data (Code)
             │
             ▼
           [10] Check Receipt Result (Code)
             │
             ▼
           [11] Receipt Found Check (Switch)
             ├── NO_RECEIPT → Return No Receipt (Return) → END
             └── HAS_RECEIPT ↓
                              │
                              ▼
                            [12] Perform Three Way Match (Code)
                              │
                              ▼
                            [13] Analyze Discrepancies (LLM)
                              │
                              ▼
                            [14] Match Outcome (Switch)
                              ├── MATCHED → [15] Notify Auto Approved (Email) → END
                              │
                              ├── PARTIAL_MATCH → [16] Generate Exception Summary (LLM)
                              │     → [17] AP Manager Review (Human Approval)
                              │     → [18] Check Approval Decision (Code)
                              │     → [19] Approval Outcome (Switch)
                              │         ├── APPROVE → [20] Notify Approved (Email) → END
                              │         └── REJECT → [21] Notify Rejected (Email) → END
                              │
                              └── MISMATCH → [22] Generate Mismatch Report (LLM)
                                    → [23] Notify Mismatch (Email) → END
```

---

## Test Prompts

**MISMATCH test (invoice ≠ PO amount):**
```
I have an invoice INV-2026-001 from Amazon for PO US165248. 1 unit of 4GB DDR6 at $35.00. Total $35.00 USD.
```

**MATCHED test (invoice = PO amount):**
```
I have an invoice INV-2026-002 from Amazon for PO US165248. 5 units of 4GB DDR6 at $50.00. Total $250.00 USD.
```

**PARTIAL_MATCH test (small variance):**
```
I have an invoice INV-2026-003 from Amazon for PO US165248. 5 units of 4GB DDR6 at $52.00. Total $260.00 USD.
```

---

## Lessons Learned (v2 → v3)

| # | v2 Assumption | v3 Reality |
|---|--------------|------------|
| 1 | Code nodes support standard JavaScript | Code nodes are a stripped-down expression evaluator — no control flow |
| 2 | `return { key: value }` works | Multi-line return causes runtime SyntaxError — must use `let result = {}; result.key = value; return result;` |
| 3 | If Condition nodes work reliably | They don't — use Code+Switch pattern instead |
| 4 | Code node output is a parsed object | Output.result may be a STRING — downstream can't access properties |
| 5 | BO q parameter filters automatically | q param must be bound in resource path as `?q={q}` |
| 6 | Oracle REST API filters work without quotes | Must use single quotes: `OrderNumber='US165248'` |
| 7 | `purchaseOrderLifeCycleDetails` takes PO number | Takes POHeaderId (numeric) — need separate purchaseOrders lookup first |
| 8 | `DeliveredAmount` indicates receipt exists | Also check `InReceivingAmount` — goods may be in receiving but not delivered |
| 9 | `&&` and parentheses work in ternaries | Sometimes blocked at save — split into separate `let` variables |
| 10 | LLM prompts can reference any node | Only nodes that exist at save time — build all nodes with placeholders first |
| 11 | Long detailed prompts are better | Shorter prompts work better — there's a character limit |
| 12 | Document Processor BO always available | May return 404 on training pods — use LLM to read `$inputMessage` instead |
