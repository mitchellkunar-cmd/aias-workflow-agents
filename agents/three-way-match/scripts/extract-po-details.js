// Node: EXTRACT_LIFECYCLE_DATA (Node 7)
// Purpose: Normalize purchaseOrderLifeCycleDetails response into clean structure
// Return Type: Object
// COMPLIANT: No function declarations, no imports, no console.log, no Date()
// UPDATED: Field names aligned to actual API spec (confirmed from AIAS BO field picker)

let lifecycleResult = $context.$nodes.FETCH_PO_LIFECYCLE_DETAILS.$output;
let header = lifecycleResult.items[0];

let po = {
    poNumber: header.OrderNumber,
    poId: header.POHeaderId,
    currency: header.CurrencyCode,
    orderedAmount: parseFloat(header.OrderedAmount) || 0,
    paidAmount: parseFloat(header.PaidAmount) || 0,
    unpaidAmount: parseFloat(header.UnpaidAmount) || 0,
    totalAmount: 0,
    hasReceipts: false,
    lines: []
};

// Note: Supplier, Status, Buyer, ProcurementBU are NOT available on this API.
// If needed, use a separate purchaseOrders BO lookup.

// Normalize schedule-level lines (PO line/schedule with qty + receipt + invoice rollups)
let schedules = header.schedules || header.Schedules || [];
for (let i = 0; i < schedules.length; i++) {
    let line = schedules[i];

    let orderedQty = parseFloat(line.OrderedQuantity) || 0;
    let orderedAmt = parseFloat(line.OrderedAmount) || 0;
    // UnitPrice not directly available — derive from amount / qty
    let unitPrice = orderedQty > 0 ? Math.round((orderedAmt / orderedQty) * 10000) / 10000 : 0;

    let normalizedLine = {
        lineNumber: line.LineNumber || (i + 1),
        poLineId: line.POLineId,
        description: line.LineDescription || line.ItemOrScheduleDescription || "",
        scheduleNumber: line.ScheduleNumber,
        orderedQty: orderedQty,
        unitPrice: unitPrice,
        amount: orderedAmt,
        uom: line.UOM || "EA",
        // Receipt data rolled up at schedule level
        receivedQty: parseFloat(line.ReceivedQuantity) || 0,
        receivedAmount: parseFloat(line.ReceivedAmount) || 0,
        deliveredQty: parseFloat(line.DeliveredQuantity) || 0,
        deliveredAmount: parseFloat(line.DeliveredAmount) || 0,
        // Invoice data rolled up at schedule level
        invoicedQty: parseFloat(line.InvoicedQuantity) || 0,
        invoicedAmount: parseFloat(line.InvoicedAmount) || 0,
        // Open to invoice (remaining uninvoiced)
        openToInvoiceQty: parseFloat(line.OpenToInvoiceQuantity) || 0,
        openToInvoiceAmount: parseFloat(line.OpenToInvoiceAmount) || 0,
        hasMultipleReceipts: line.HasMultipleReceiptsFlag === "Y"
    };

    // Check if any receipts exist
    if (normalizedLine.receivedQty > 0) {
        po.hasReceipts = true;
    }

    po.totalAmount += normalizedLine.amount;
    po.lines.push(normalizedLine);
}

po.totalAmount = Math.round(po.totalAmount * 100) / 100;

return po;
