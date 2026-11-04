# PO Status Checker — Workflow Design

**Purpose:** User provides a PO number, agent looks it up in Fusion and returns status/amounts.
**Test goal:** Validate that Claude-generated JSON can be imported into AIAS and BOs auto-create.

## Flow

```
START
  │
  ▼
[1] Extract PO Number (LLM) — parse PO number from user input
  │
  ▼
[2] Build PO Query (Code) — construct query string with single quotes
  │
  ▼
[3] Lookup Purchase Order (BO Function) — call purchaseOrders API
  │
  ▼
[4] Check PO Result (Code) — return FOUND or NOT_FOUND
  │
  ▼
[5] PO Found Check (Switch)
  ├── NOT_FOUND → [6] Return No PO (Return) → END
  └── FOUND → [7] Summarize PO Status (LLM) → [8] Return PO Status (Return) → END
```

## Business Object

Uses `purchaseOrders` with expanded fields: OrderNumber, POHeaderId, Status, Supplier, OrderedAmount, CurrencyCode, Description, BuyerEmailAddress

## Variables

None needed — simple stateless lookup.
