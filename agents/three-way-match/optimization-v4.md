# AP 3-Way Match Agent — v4 Real-World Optimization

**Date:** 2026-06-09
**Trigger:** Live run of `AP_THREE_WAY_MATCH_AGENT_ (1).json` on the Vision pod (demo-pod) showed the
match decision is made on the **PO header total only** — the line-level engine never runs.

---

## 1. Root Cause (confirmed)

The v3 build deliberately punted line matching because AIAS Code nodes can't loop, leaving two defects:

- **Node `EXTRACT_LIFECYCLE_DATA`** ends with `result.lines = []` — PO line detail is never loaded.
- **Node `PERFORM_THREE_WAY_MATCH`** just bundles `{invoice, poData(lines:[]), tolerances}` for the LLM.
- **Node `ANALYZE_DISCREPANCIES`** therefore receives invoice lines but **no PO lines**, so it compares
  `invoice.TotalAmount` to `PO.OrderedAmount` at the header level only.

**Impact:** any invoice whose *total* ties out auto-approves, even if individual lines are over-billed,
re-priced, or for the wrong items. Demonstrated against real PO 162035:
invoice qty 4 @ $189.50 = $758 (PO: qty 2 @ $379 = $758) → current build = MATCHED; correct = MISMATCH.

---

## 2. The Fix — load real PO lines (verified against the pod)

`purchaseOrderLifeCycleDetails` returns line detail in child collections. A single GET with `expand`
returns them inline (verified: Dell PO 162070 returned all 24 schedule lines):

```
GET /fscmRestApi/resources/11.13.18.05/purchaseOrderLifeCycleDetails/{id}?expand=schedules,receipts
```

`schedules` and `receipts` come back as **direct arrays** (not `{items:[]}`). Per-line fields available:
`POLineId`, `LineNumber`, `LineNumberScheduleNumber`, `LineDescription`, `OrderedQuantity`, `OrderedAmount`,
`ReceivedQuantity`, `ReceivedAmount`, `DeliveredQuantity`, `InvoicedQuantity`, `InvoicedAmount`, `UOM`,
`CurrencyCode`. (No `UnitPrice` field — derive `UnitPrice = OrderedAmount / OrderedQuantity`.)

### 2a. BO change — Fetch PO Lifecycle Details
- **Resource Path:** `/fscmRestApi/resources/11.13.18.05/purchaseOrderLifeCycleDetails/{purchaseOrderLifeCycleDetails_Id}?expand=schedules,receipts`
- **Add schedule child fields** from specification: OrderedQuantity, OrderedAmount, ReceivedQuantity,
  DeliveredQuantity, InvoicedQuantity, InvoicedAmount, LineDescription, LineNumber, POLineId, UOM, CurrencyCode.

### 2b. Code change — Extract Lifecycle Data (replace `lines = []`)
AIAS-compliant single line (no for/if/function/=>):
```
let header = $context.$nodes.FETCH_PO_LIFECYCLE_DETAILS.$output; let sched = header.schedules ? header.schedules : []; let hasRec = header.DeliveredAmount ? true : false; let hasRec2 = header.InReceivingAmount ? true : false; let result = {}; result.poNumber = header.OrderNumber; result.poId = header.POHeaderId; result.currency = header.CurrencyCode; result.orderedAmount = header.OrderedAmount || 0; result.totalAmount = header.OrderedAmount || 0; result.hasReceipts = hasRec ? true : hasRec2; result.lineCount = sched.length; result.lines = sched; return result;
```
> Note: downstream deterministic nodes should read PO lines from `FETCH_PO_LIFECYCLE_DETAILS.$output.schedules`
> directly — a Code node's `$output.result` can serialize as a STRING, breaking `.lines` access (build-guide rule).

---

## 3. Matching — two tiers

### Tier A (do now, no new nodes): real line data + rigorous prompt
Now that the LLM actually receives PO lines, rewrite `ANALYZE_DISCREPANCIES` to do explicit per-line matching.
This is a large accuracy gain with zero structural change. See `prompts/analyze-discrepancies-v4.md`.

Key rules baked into the prompt:
- Match each invoice line to a PO schedule line **by PO line number** (`POLineNumber` on the invoice ⇄
  `LineNumber`/`LineNumberScheduleNumber` on the schedule). Fall back to exact `LineDescription` ONLY if the
  description is unique on the PO; if a description repeats (e.g., Dell's 24x "Computer Supplies"), flag
  `AMBIGUOUS_MATCH` and do not auto-approve.
- Derive PO `UnitPrice = OrderedAmount / OrderedQuantity`.
- Compare **invoice qty → ReceivedQuantity** (true 3-way), invoice unit price → PO unit price,
  invoice amount → PO line amount.
- Tolerances: price ±2% or ±$0.50; qty ±2% or ±1 unit; line amount ±$100. WARN = up to 2×; beyond = FAIL.
- Overall: MATCHED = every line PASS; PARTIAL_MATCH = warns only, or ≤1 FAIL with majority PASS;
  MISMATCH = otherwise. Plus currency-equality check and a header-total cross-check.

### Tier B (financial-grade hardening): deterministic loop
For audit-grade, non-probabilistic gating (recommended before auto-paying real money):
- **For Loop** node over `VALIDATE_AND_NORMALIZE_INVOICE.$output.Lines`.
- Inner **Code** node matches the current invoice line to its PO schedule line (read from
  `FETCH_PO_LIFECYCLE_DETAILS.$output.schedules`) and returns that one line's qty/price/amount PASS/WARN/FAIL
  + rootCause — single line, no loop, so it's AIAS-legal.
- **Code** aggregate → counts → deterministic `MatchStatus` (your existing `three-way-match.js` logic,
  relocated into the per-line node + an aggregator).
- LLM (`ANALYZE_DISCREPANCIES` / exception / mismatch) writes the **narrative only** — it no longer decides.

Recommendation: ship Tier A immediately; move to Tier B for the auto-approve path so a payment is never
released on LLM arithmetic.

---

## 4. Validate & Normalize — capture the PO line number
Add `POLineNumber` to each invoice line so matching keys on it (critical for repeated descriptions).

Updated output specification (Lines item):
```json
{"LineNumber":{"type":"number"},"POLineNumber":{"type":"number"},"Description":{"type":"string"},"Quantity":{"type":"number"},"UnitPrice":{"type":"number"},"Amount":{"type":"number"}}
```
Prompt addition: "If the invoice references a PO line number for a line, capture it as POLineNumber."

---

## 5. Dual Invoice Input — PDF upload + prompt text

Add an input router at the top so the agent accepts either an uploaded PDF or invoice text in the prompt.

```
START
  → [Code] Detect Input Type        // returns "PDF" or "TEXT"
  → [Switch] Input Type
       ├─ PDF  → [Document Processor] Extract Invoice PDF → [LLM] Validate & Normalize (reads doc output)
       └─ TEXT → [LLM] Validate & Normalize (reads $inputMessage)
  → [Code] Build Lifecycle Lookup → ... (unchanged)
```

- **Enable file upload:** Agent Team ▸ Chat Experience tab ▸ file upload ON (`chatExpTPFileUploadEnabledFlag`
  is currently false in the JSON).
- **Document Processor node:** Family FIN ▸ Product Financial Common ▸ BO *Doc IO Unstructured Document
  Recognition* ▸ function `unstructuredRecognition`.
- **Detect Input Type (Code, single line)** — checks for an uploaded document/attachment, else text:
```
let att = $context.$system.$attachments ? $context.$system.$attachments : []; let hasFile = att.length > 0; let result = {}; result.type = hasFile ? "PDF" : "TEXT"; return result;
```
  (Confirm the exact attachment context path in your AIAS version; the email-trigger path uses
  `$context.$triggers.EMAIL.$input.attachments`.)
- **Validate & Normalize on the PDF branch** references the Document Processor output instead of
  `$inputMessage`.

> ⚠️ Pod caveat: build-guide note #12 — Document Processor may return 404 on training/Vision pods. Validate the
> PDF branch on a real prod tenant; the TEXT branch works everywhere.

---

## 6. Build / Verification Checklist
- [ ] Add `?expand=schedules,receipts` to Fetch PO Lifecycle Details; add schedule child fields.
- [ ] Replace Extract Lifecycle Data script (2b) — lines now populated.
- [ ] Add POLineNumber to Validate & Normalize schema + prompt.
- [ ] Swap in analyze-discrepancies-v4 prompt (Tier A) — or build the For-Loop (Tier B).
- [ ] Add input router + Document Processor (dual input).
- [ ] Regression-test: rerun the synthetic over-bill on PO 162035 (qty 4 @ $189.50 = $758) → must NOT be
      MATCHED. Rerun a true exact match (PO 162035 qty 2 @ $379) → MATCHED. Run a Dell 162070 line with a
      single over-bill → PARTIAL/MISMATCH (proves line-level + PO-line-number keying).
```
