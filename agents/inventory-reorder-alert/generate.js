const real = require('./AP_THREE_WAY_MATCH_COPY.json');

const startNode = JSON.parse(JSON.stringify(real.Specification.dataPipeline.pipelineNodes.find(n => n.type === 'START')));
const endNode = JSON.parse(JSON.stringify(real.Specification.dataPipeline.pipelineNodes.find(n => n.type === 'END')));

const ids = {
  extractItem: '1774000001000',
  buildQuery: '1774000002000',
  lookupBalance: '1774000003000',
  checkFound: '1774000004000',
  itemSwitch: '1774000005000',
  returnNotFound: '1774000006000',
  checkStock: '1774000007000',
  lowStockCheck: '1774000008000',
  reorderSummary: '1774000009000',
  sendAlert: '1774000010000',
  summarizeHealthy: '1774000011000'
};

const CODE_OUTPUT_SPEC = '{\n  "$schema": "http://json-schema.org/draft-04/schema#",\n  "type": "object",\n  "properties": {\n    "result": {\n      "type": "object"\n    },\n    "timeout": {\n      "type": "boolean"\n    },\n    "error": {\n      "type": "string"\n    }\n  },\n  "required": [\n    "output",\n    "timeout",\n    "error"\n  ]\n}';

startNode.outcomes.success = ids.extractItem;

const nodes = [
  startNode,
  endNode,
  // [1] Extract Item Details (LLM)
  {
    metadata: { name: 'Extract Item Details' },
    outcomes: { success: ids.buildQuery },
    code: 'EXTRACT_ITEM_DETAILS',
    id: ids.extractItem,
    inputs: [{
      id: ids.extractItem + '_1',
      name: 'prompt',
      type: 'string',
      value: 'Extract the inventory item name or number and organization name from the user input. Input: {{$context.$system.$inputMessage}}. Return JSON matching the output specification. If no item is found, return ItemName as null.'
    }],
    outputSpecification: '{"type":"object","properties":{"ItemName":{"type":"string"},"OrganizationName":{"type":"string"}}}',
    type: 'LLM'
  },
  // [2] Build Query (Code)
  {
    metadata: {
      name: 'Build Inventory Query',
      returnType: 'object',
      sourceCode: "let item = $context.$nodes.EXTRACT_ITEM_DETAILS.$output.ItemName; let org = $context.$nodes.EXTRACT_ITEM_DETAILS.$output.OrganizationName; let result = {}; result.queryString = item ? \"ItemNumber='\" + item + \"'\" : null; result.hasItem = item ? true : false; return result;"
    },
    outcomes: { success: ids.lookupBalance },
    code: 'BUILD_INVENTORY_QUERY',
    id: ids.buildQuery,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [3] Lookup On-Hand Balance (BO)
  {
    metadata: {
      businessObjectCode: 'ORA_SCM_INV_ONHANDBALANCE',
      functionName: 'getall_inventoryOnhandBalances',
      name: 'Lookup On Hand Balance'
    },
    outcomes: { success: ids.checkFound },
    code: 'LOOKUP_ON_HAND_BALANCE',
    id: ids.lookupBalance,
    inputs: [{
      id: ids.lookupBalance + '_1',
      name: 'q',
      type: 'string',
      value: '{{$context.$nodes.BUILD_INVENTORY_QUERY.$output.result.queryString}}'
    }],
    outputSpecification: '{}',
    type: 'BO_FUNCTION'
  },
  // [4] Check Item Found (Code) — fixed: checks items[0] not just items
  {
    metadata: {
      name: 'Check Item Found',
      returnType: 'string',
      sourceCode: 'let output = $context.$nodes.LOOKUP_ON_HAND_BALANCE.$output; let first = output ? output.items[0] : null; let hasItems = first ? "FOUND" : "NOT_FOUND"; return hasItems;'
    },
    outcomes: { success: ids.itemSwitch },
    code: 'CHECK_ITEM_FOUND',
    id: ids.checkFound,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [5] Item Found Switch
  {
    metadata: { name: 'Item Found Check' },
    outcomes: { FOUND: ids.checkStock, NOT_FOUND: ids.returnNotFound },
    code: 'ITEM_FOUND_CHECK',
    convergenceTargetId: 'end',
    id: ids.itemSwitch,
    inputs: [{
      id: ids.itemSwitch + '_1',
      name: 'caseExpression',
      type: 'string',
      value: '{{$context.$nodes.CHECK_ITEM_FOUND.$output.result}}'
    }],
    type: 'SWITCH'
  },
  // [6] Return Not Found
  {
    metadata: { name: 'Return Not Found' },
    outcomes: {},
    code: 'RETURN_NOT_FOUND',
    convergenceTargetId: 'end',
    id: ids.returnNotFound,
    inputs: [{
      id: ids.returnNotFound + '_1',
      name: 'returnValue',
      type: 'string',
      value: 'ITEM_NOT_FOUND'
    }],
    type: 'RETURN'
  },
  // [7] Check Stock Level (Code) — compare on-hand to threshold
  {
    metadata: {
      name: 'Check Stock Level',
      returnType: 'string',
      sourceCode: 'let output = $context.$nodes.LOOKUP_ON_HAND_BALANCE.$output; let qty = output.items[0].OnhandQuantity || 0; let lowStock = qty < 100 ? "true" : "false"; return lowStock;'
    },
    outcomes: { success: ids.lowStockCheck },
    code: 'CHECK_STOCK_LEVEL',
    id: ids.checkStock,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [8] Low Stock? (If Condition)
  {
    metadata: { name: 'Low Stock Check' },
    outcomes: { 'true': ids.reorderSummary, 'false': ids.summarizeHealthy },
    code: 'LOW_STOCK_CHECK',
    convergenceTargetId: 'end',
    id: ids.lowStockCheck,
    inputs: [{
      id: ids.lowStockCheck + '_1',
      name: 'condition',
      type: 'string',
      value: '{{$context.$nodes.CHECK_STOCK_LEVEL.$output.result}} == "true"'
    }],
    type: 'CONDITION'
  },
  // [9] Generate Reorder Summary (LLM)
  {
    metadata: { name: 'Generate Reorder Summary' },
    outcomes: { success: ids.sendAlert },
    code: 'GENERATE_REORDER_SUMMARY',
    id: ids.reorderSummary,
    inputs: [{
      id: ids.reorderSummary + '_1',
      name: 'prompt',
      type: 'string',
      value: 'You are an inventory management analyst. The on-hand balance is critically low. Inventory Data: {{$context.$nodes.LOOKUP_ON_HAND_BALANCE.$output}}. Generate a reorder alert summary including the item, organization, current quantity, and a recommendation to reorder. Be concise and urgent.'
    }],
    type: 'LLM'
  },
  // [10] Send Low Stock Alert (Email)
  {
    metadata: { name: 'Send Low Stock Alert', type: 'GENERIC' },
    outcomes: { success: 'end' },
    code: 'SEND_LOW_STOCK_ALERT',
    id: ids.sendAlert,
    inputs: [
      { id: ids.sendAlert + '_1', name: 'toList', type: 'string', value: 'alerts@example.com' },
      { id: ids.sendAlert + '_2', name: 'ccList', type: 'string' },
      { id: ids.sendAlert + '_3', name: 'subject', type: 'string', value: 'LOW STOCK ALERT: Inventory Below Reorder Threshold' },
      { id: ids.sendAlert + '_4', name: 'body', type: 'string', value: 'An inventory item has fallen below the reorder threshold. Please review and initiate a replenishment order.' },
      { id: ids.sendAlert + '_5', name: 'attachments', type: 'object' }
    ],
    type: 'EMAIL'
  },
  // [11] Summarize Healthy Stock (LLM)
  {
    metadata: { name: 'Summarize Healthy Stock' },
    outcomes: { success: 'end' },
    code: 'SUMMARIZE_HEALTHY_STOCK',
    id: ids.summarizeHealthy,
    inputs: [{
      id: ids.summarizeHealthy + '_1',
      name: 'prompt',
      type: 'string',
      value: 'Summarize the inventory on-hand status for the user. Inventory Data: {{$context.$nodes.LOOKUP_ON_HAND_BALANCE.$output}}. Stock levels are healthy. Include the item, organization, current quantity, and unit of measure. Be concise and clear.'
    }],
    type: 'LLM'
  }
];

const result = JSON.parse(JSON.stringify(real));
result.Specification.dataPipeline.pipelineNodes = nodes;
result.Specification.humanApprovalFlag = false;
result.Specification.dataPipeline.variables = [];

result.dependencies = {
  boFunctionNodes: [{
    ObjectProperties: {
      jsonSchemaName: 'SupportedBusinessObject.objectProperties',
      jsonSchemaVersion: 1,
      tools: [{
        bodyTemplate: '',
        description: 'Get inventory on-hand balances',
        id: 0,
        isNew: true,
        name: 'getall_inventoryOnhandBalances',
        operationType: 'GET',
        parameterDefinitions: [{
          dataType: 'string',
          description: 'Query filter to search inventory on-hand balances by item',
          id: 1,
          isToken: true,
          name: 'q'
        }],
        resourcePath: '/fscmRestApi/resources/11.13.18.05/inventoryOnhandBalances?q={q}',
        resourceType: 'ADF_BC_FIXED_QUERY',
        sampleQueries: [],
        type: 'BUS_OBJECT',
        useNativeAuthentication: true
      }]
    },
    ObjectCode: 'ORA_SCM_INV_ONHANDBALANCE',
    Family: 'SCM',
    Product: 'INVENTORY_MANAGEMENT',
    ObjectSource: 'ADF_BC',
    Category: null,
    RestResourcePath: '/fscmRestApi/resources/11.13.18.05/inventoryOnhandBalances',
    RestResourceIdentifier: 'identifier_not_known',
    RestSupportedOperations: '{"allowedOperations": {"GET": true, "POST": true, "PATCH": true, "DELETE": true}}',
    ParentSupptObjectId: null,
    MandatoryFlag: false,
    SeededFlag: false,
    ObjectDisplayName: 'Inventory On Hand Balance',
    Name: 'Inventory On Hand Balance',
    Description: 'Look up inventory on-hand balances by item number.',
    CreatedBy: 'SCM_IMPL',
    CreationDate: '2026-03-17T00:00:00.000+00:00'
  }],
  agentNodes: [],
  workflowNodes: [],
  documentProcessorNodes: [],
  ragDocumentToolNodes: [],
  toolNodes: [],
  externalRestNodes: []
};

result.WorkflowCode = 'INVENTORY_REORDER_ALERT';
result.Name = 'Example Inventory Reorder Alert';
result.Description = 'Checks inventory on-hand balances and alerts when stock falls below reorder threshold.';
result.Family = 'SCM';
result.Product = 'INVENTORY_MANAGEMENT';
result.partnerMetadata = { Description: 'Example Inventory Reorder Alert', Name: 'Mitch Kunar' };

const fs = require('fs');
fs.writeFileSync('./INVENTORY_REORDER_ALERT.json', JSON.stringify(result, null, 2));
console.log('Done. 13 nodes (including START/END).');
console.log('BO: ORA_SCM_INV_ONHANDBALANCE (inventoryOnhandBalances)');
console.log('Node types: LLM, CODE, BO_FUNCTION, SWITCH, RETURN, CONDITION, EMAIL');
console.log('Bug fix applied: items[0] check instead of items truthy check');
console.log('Post-import: Add fields from specification on BO, configure LLM provider, publish');
