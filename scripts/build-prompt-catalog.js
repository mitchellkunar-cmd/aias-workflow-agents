const fs = require('fs');
const path = require('path');

const FIELDS_DIR = path.join(__dirname, '..', 'describe-catalog', 'fields');
const OUTPUT = path.join(__dirname, '..', 'describe-catalog', 'prompt-catalog.json');

// Key resources organized by module
const KEY_RESOURCES = [
  // Inventory
  'inventoryOnhandBalances','inventoryMovementRequests','inventoryMovementRequestLines',
  'inventoryItemLots','inventoryItemSerialNumbers','inventoryCountTasks',
  'inventoryOrganizations','inventoryReservations','inventoryPicks','inventoryPickLines',
  'inventoryCompletedTransactions','inventoryStagedTransactions',
  'subinventories','physicalInventories','physicalInventoryAdjustments',
  'inventoryReplenishParameters','inventoryTransactions','materialTransactions',
  'transferOrders','transferOrderLinesForReceiving',
  // Procurement
  'purchaseOrders','purchaseRequisitions','purchaseOrderLifeCycleDetails',
  'suppliers','purchaseAgreements',
  // Receiving / Shipping
  'receivingReceiptRequests','inboundShipments','inTransitShipments',
  'shipments','shipmentLines','shippingParameters',
  // Invoices / Payables
  'invoices','payablesOptions',
  // Items
  'itemsV2','itemCatalogs',
  // Planning
  'demandAndSupplyPlans','demandPlans','planningItems',
  // Manufacturing
  'workOrders','workDefinitions',
  // Order Management
  'salesOrdersForOrderHub',
  // Receivables
  'receivablesInvoices','receivablesCreditMemos',
  // GL
  'publicSectorJournalHeaders',
];

const catalog = {};

for (const resource of KEY_RESOURCES) {
  const file = path.join(FIELDS_DIR, `${resource}.json`);
  if (!fs.existsSync(file)) { console.log(`Missing: ${resource}`); continue; }

  const data = JSON.parse(fs.readFileSync(file, 'utf8'));

  catalog[resource] = {
    fields: data.attributes.map(a => `${a.name} (${a.type})`),
    children: data.children.map(c => ({
      name: c.name,
      fields: c.attributes.map(a => `${a.name} (${a.type})`),
    })),
  };
}

fs.writeFileSync(OUTPUT, JSON.stringify(catalog, null, 2));

// Also build a text version for the system prompt
let promptText = '## Confirmed Oracle Fusion REST API Field Names\n\n';
promptText += 'Use ONLY these field names when generating BO definitions. Do NOT guess field names.\n\n';

for (const [resource, data] of Object.entries(catalog)) {
  promptText += `### ${resource}\n`;
  promptText += `Fields: ${data.fields.join(', ')}\n`;
  if (data.children.length > 0) {
    for (const child of data.children) {
      if (child.fields.length > 0) {
        promptText += `  Child "${child.name}": ${child.fields.join(', ')}\n`;
      }
    }
  }
  promptText += '\n';
}

const promptFile = path.join(__dirname, '..', 'describe-catalog', 'prompt-fields.txt');
fs.writeFileSync(promptFile, promptText);

console.log(`Catalog: ${Object.keys(catalog).length} resources`);
console.log(`Prompt text: ${(promptText.length / 1024).toFixed(1)}KB`);
console.log(`Saved to: ${OUTPUT}`);
console.log(`Prompt file: ${promptFile}`);
