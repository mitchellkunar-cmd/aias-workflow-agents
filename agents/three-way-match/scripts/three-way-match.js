// Node: PERFORM_THREE_WAY_MATCH (Node 9)
// Purpose: Core 3-way matching engine — compares Invoice vs PO vs Receipt line by line
// Return Type: Object
// COMPLIANT: No function declarations, no imports, no console.log, no Date()

let invoice = $context.$nodes.VALIDATE_NORMALIZE_INVOICE.$output;
let lifecycle = $context.$nodes.EXTRACT_LIFECYCLE_DATA.$output.result;

// --- Tolerance Configuration ---
let tolerancePct = $context.$variables.TolerancePercent || 2;     // 2%
let toleranceAmt = $context.$variables.ToleranceAmount || 100;    // $100
let tolerancePricePct = 2;                                        // 2%
let tolerancePriceAmt = 0.50;                                     // $0.50
let toleranceQtyPct = 2;                                          // 2%
let toleranceQtyUnit = 1;                                         // 1 unit

// --- Build PO line lookup (by description since ItemNumber not on this API) ---
let poLines = {};
for (let i = 0; i < lifecycle.lines.length; i++) {
    let pl = lifecycle.lines[i];
    let descKey = (pl.description || "").toUpperCase().trim();
    if (descKey) { poLines[descKey] = pl; }
    // Also index by line number for direct matching
    poLines["LINE_" + pl.lineNumber] = pl;
}

// --- Match each invoice line ---
let lineResults = [];
let passCount = 0;
let warnCount = 0;
let failCount = 0;
let totalVariance = 0;

for (let i = 0; i < invoice.Lines.length; i++) {
    let invLine = invoice.Lines[i];
    let descKey = (invLine.Description || invLine.ItemNumber || "").toUpperCase().trim();

    // Find matching PO/lifecycle line by description or line number
    let matchedLine = poLines[descKey] || null;
    // Fallback: try matching by PO line number reference
    if (!matchedLine && invLine.POLineNumber) {
        for (let j = 0; j < lifecycle.lines.length; j++) {
            if (lifecycle.lines[j].lineNumber === invLine.POLineNumber) {
                matchedLine = lifecycle.lines[j];
                break;
            }
        }
    }
    // Fallback: try matching by line number position
    if (!matchedLine && invLine.LineNumber && invLine.LineNumber <= lifecycle.lines.length) {
        matchedLine = lifecycle.lines[invLine.LineNumber - 1];
    }

    let result = {
        invoiceLineNumber: invLine.LineNumber,
        itemNumber: invLine.ItemNumber,
        description: invLine.Description,
        invoiceQty: invLine.Quantity,
        invoicePrice: invLine.UnitPrice,
        invoiceAmount: invLine.Amount,
        poQty: matchedLine ? matchedLine.orderedQty : null,
        poPrice: matchedLine ? matchedLine.unitPrice : null,
        poAmount: matchedLine ? matchedLine.amount : null,
        receiptQty: matchedLine ? matchedLine.receivedQty : null,
        deliveredQty: matchedLine ? matchedLine.deliveredQty : null,
        quantityMatch: "FAIL",
        priceMatch: "FAIL",
        amountMatch: "FAIL",
        varianceAmount: 0,
        variancePercent: 0,
        rootCause: "NONE"
    };

    // --- No matching PO line ---
    if (!matchedLine) {
        result.rootCause = "ITEM_NOT_ON_PO";
        failCount++;
        lineResults.push(result);
        continue;
    }

    // --- No receipt data for this line ---
    if (!matchedLine.receivedQty && matchedLine.receivedQty !== 0) {
        result.rootCause = "NO_RECEIPT_FOR_LINE";
        // Still check price since we have PO data
        let priceDiff = Math.abs(invLine.UnitPrice - matchedLine.unitPrice);
        let pricePctDiff = matchedLine.unitPrice !== 0 ? (priceDiff / Math.abs(matchedLine.unitPrice)) * 100 : 0;
        result.priceMatch = (priceDiff <= tolerancePriceAmt || pricePctDiff <= tolerancePricePct) ? "PASS" :
                            (pricePctDiff <= tolerancePricePct * 2) ? "WARN" : "FAIL";
        failCount++;
        lineResults.push(result);
        continue;
    }

    // --- Quantity Check: Invoice Qty vs Received/Delivered Qty (from schedule rollup) ---
    let qtyExpected = matchedLine.deliveredQty || matchedLine.receivedQty;
    let qtyDiff = Math.abs(invLine.Quantity - qtyExpected);
    let qtyPctDiff = qtyExpected !== 0 ? (qtyDiff / Math.abs(qtyExpected)) * 100 : 0;
    result.quantityMatch = (qtyDiff <= toleranceQtyUnit || qtyPctDiff <= toleranceQtyPct) ? "PASS" :
                           (qtyPctDiff <= toleranceQtyPct * 2) ? "WARN" : "FAIL";

    if (result.quantityMatch === "FAIL") {
        if (invLine.Quantity > qtyExpected) {
            result.rootCause = "QUANTITY_OVERBILLED";
        } else if (qtyExpected < matchedLine.orderedQty) {
            result.rootCause = "PARTIAL_DELIVERY";
        } else if (qtyExpected > matchedLine.orderedQty) {
            result.rootCause = "OVER_SHIPMENT";
        } else {
            result.rootCause = "UNDER_SHIPMENT";
        }
    }

    // --- Price Check: Invoice Price vs PO Price ---
    let priceDiff = Math.abs(invLine.UnitPrice - matchedLine.unitPrice);
    let pricePctDiff = matchedLine.unitPrice !== 0 ? (priceDiff / Math.abs(matchedLine.unitPrice)) * 100 : 0;
    result.priceMatch = (priceDiff <= tolerancePriceAmt || pricePctDiff <= tolerancePricePct) ? "PASS" :
                        (pricePctDiff <= tolerancePricePct * 2) ? "WARN" : "FAIL";

    if (result.priceMatch === "FAIL" && result.rootCause === "NONE") {
        result.rootCause = "PRICE_CHANGE";
    }

    // --- Amount Check: Invoice Amount vs PO Amount ---
    let amtDiff = Math.abs(invLine.Amount - matchedLine.amount);
    let amtPctDiff = matchedLine.amount !== 0 ? (amtDiff / Math.abs(matchedLine.amount)) * 100 : 0;
    result.amountMatch = (amtDiff <= toleranceAmt || amtPctDiff <= tolerancePct) ? "PASS" :
                         (amtPctDiff <= tolerancePct * 2) ? "WARN" : "FAIL";

    // --- Calculate variance ---
    result.varianceAmount = Math.round((invLine.Amount - matchedLine.amount) * 100) / 100;
    result.variancePercent = matchedLine.amount !== 0
        ? Math.round((Math.abs(result.varianceAmount) / matchedLine.amount) * 10000) / 100
        : 0;
    totalVariance += Math.abs(result.varianceAmount);

    // --- Tally results ---
    let checks = [result.quantityMatch, result.priceMatch, result.amountMatch];
    if (checks.indexOf("FAIL") !== -1) {
        failCount++;
    } else if (checks.indexOf("WARN") !== -1) {
        warnCount++;
    } else {
        passCount++;
        result.rootCause = "NONE";
    }

    lineResults.push(result);
}

// --- Determine overall match status ---
let matchStatus;
let totalLines = invoice.Lines.length;

if (failCount === 0 && warnCount === 0) {
    matchStatus = "MATCHED";
} else if (failCount === 0 && warnCount > 0) {
    matchStatus = "PARTIAL_MATCH";
} else if (failCount <= 1 && passCount >= (totalLines / 2)) {
    matchStatus = "PARTIAL_MATCH";
} else {
    matchStatus = "MISMATCH";
}

// --- Total amount comparison ---
let invoiceTotal = invoice.TotalAmount || invoice.SubtotalAmount || 0;
let poTotal = lifecycle.totalAmount || 0;
let totalAmountVariance = Math.round((invoiceTotal - poTotal) * 100) / 100;
let totalAmountVariancePct = poTotal !== 0
    ? Math.round((Math.abs(totalAmountVariance) / poTotal) * 10000) / 100
    : 0;

return {
    matchStatus: matchStatus,
    totalLines: totalLines,
    passCount: passCount,
    warnCount: warnCount,
    failCount: failCount,
    invoiceTotal: invoiceTotal,
    poTotal: poTotal,
    totalAmountVariance: totalAmountVariance,
    totalAmountVariancePct: totalAmountVariancePct,
    totalLineVariance: Math.round(totalVariance * 100) / 100,
    lineResults: lineResults
};
