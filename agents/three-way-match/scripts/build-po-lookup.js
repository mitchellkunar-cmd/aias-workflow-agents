// Node: BUILD_LIFECYCLE_LOOKUP (Node 4)
// Purpose: Construct query parameters for purchaseOrderLifeCycleDetails lookup
// Return Type: Object
// COMPLIANT: No function declarations, no imports, no console.log, no Date()

let invoice = $context.$nodes.VALIDATE_NORMALIZE_INVOICE.$output;

let result = {
    poNumber: null,
    supplierName: null,
    lookupStrategy: null
};

// Primary strategy: Direct PO number lookup
if (invoice.PONumber && invoice.PONumber.trim() !== "") {
    result.poNumber = invoice.PONumber.trim();
    result.supplierName = invoice.SupplierName;
    result.lookupStrategy = "DIRECT_PO_NUMBER";
}
// Fallback strategy: Search by supplier + amount + date range
else {
    result.supplierName = invoice.SupplierName;
    result.invoiceAmount = invoice.TotalAmount;
    result.invoiceDate = invoice.InvoiceDate;
    result.lookupStrategy = "SUPPLIER_AMOUNT_SEARCH";
}

return result;
