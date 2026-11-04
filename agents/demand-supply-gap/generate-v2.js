const real = require('./AP_THREE_WAY_MATCH_COPY.json');

const startNode = JSON.parse(JSON.stringify(real.Specification.dataPipeline.pipelineNodes.find(n => n.type === 'START')));
const endNode = JSON.parse(JSON.stringify(real.Specification.dataPipeline.pipelineNodes.find(n => n.type === 'END')));

const ids = {
  extractPlan: '1773900001000',
  buildQuery: '1773900002000',
  lookupPlan: '1773900003000',
  checkFound: '1773900004000',
  planSwitch: '1773900005000',
  returnNotFound: '1773900006000',
  extractPlanId: '1773900007000',
  fetchDemands: '1773900008000',
  analyzeGap: '1773900009000',
  checkSeverity: '1773900010000',
  criticalCheck: '1773900011000',
  sendAlert: '1773900012000',
  summarize: '1773900013000'
};

const CODE_OUTPUT_SPEC = '{\n  "$schema": "http://json-schema.org/draft-04/schema#",\n  "type": "object",\n  "properties": {\n    "result": {\n      "type": "object"\n    },\n    "timeout": {\n      "type": "boolean"\n    },\n    "error": {\n      "type": "string"\n    }\n  },\n  "required": [\n    "output",\n    "timeout",\n    "error"\n  ]\n}';

startNode.outcomes.success = ids.extractPlan;

const nodes = [
  startNode,
  endNode,
  // [1] Extract Plan Name (LLM)
  {
    metadata: { name: 'Extract Plan Details' },
    outcomes: { success: ids.buildQuery },
    code: 'EXTRACT_PLAN_DETAILS',
    id: ids.extractPlan,
    inputs: [{
      id: ids.extractPlan + '_1',
      name: 'prompt',
      type: 'string',
      value: 'Extract the supply chain plan name from the user input. Input: {{$context.$system.$inputMessage}}. Return JSON matching the output specification. If no plan name is found, return PlanName as null.'
    }],
    outputSpecification: '{"type":"object","properties":{"PlanName":{"type":"string"}}}',
    type: 'LLM'
  },
  // [2] Build Plan Query (Code)
  {
    metadata: {
      name: 'Build Plan Query',
      returnType: 'object',
      sourceCode: "let plan = $context.$nodes.EXTRACT_PLAN_DETAILS.$output.PlanName; let result = {}; result.queryString = plan ? \"PlanName='\" + plan + \"'\" : null; result.hasPlan = plan ? true : false; return result;"
    },
    outcomes: { success: ids.lookupPlan },
    code: 'BUILD_PLAN_QUERY',
    id: ids.buildQuery,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [3] Lookup Plan Header (BO)
  {
    metadata: {
      businessObjectCode: 'ORA_SCM_PLANNING_DEMANDSUPPLYPLAN',
      functionName: 'getall_demandAndSupplyPlans',
      name: 'Lookup Demand Supply Plan'
    },
    outcomes: { success: ids.checkFound },
    code: 'LOOKUP_DEMAND_SUPPLY_PLAN',
    id: ids.lookupPlan,
    inputs: [{
      id: ids.lookupPlan + '_1',
      name: 'q',
      type: 'string',
      value: '{{$context.$nodes.BUILD_PLAN_QUERY.$output.result.queryString}}'
    }],
    outputSpecification: '{}',
    type: 'BO_FUNCTION'
  },
  // [4] Check Plan Found (Code)
  {
    metadata: {
      name: 'Check Plan Found',
      returnType: 'string',
      sourceCode: 'let output = $context.$nodes.LOOKUP_DEMAND_SUPPLY_PLAN.$output; let items = output ? output.items : null; let hasItems = items ? "FOUND" : "NOT_FOUND"; return hasItems;'
    },
    outcomes: { success: ids.planSwitch },
    code: 'CHECK_PLAN_FOUND',
    id: ids.checkFound,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [5] Plan Found Switch
  {
    metadata: { name: 'Plan Found Check' },
    outcomes: { FOUND: ids.extractPlanId, NOT_FOUND: ids.returnNotFound },
    code: 'PLAN_FOUND_CHECK',
    convergenceTargetId: 'end',
    id: ids.planSwitch,
    inputs: [{
      id: ids.planSwitch + '_1',
      name: 'caseExpression',
      type: 'string',
      value: '{{$context.$nodes.CHECK_PLAN_FOUND.$output.result}}'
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
      value: 'PLAN_NOT_FOUND'
    }],
    type: 'RETURN'
  },
  // [7] Extract Plan ID (Code) — get PlanId for child resource call
  {
    metadata: {
      name: 'Extract Plan ID',
      returnType: 'string',
      sourceCode: 'let plan = $context.$nodes.LOOKUP_DEMAND_SUPPLY_PLAN.$output; let planId = plan.items[0].PlanId; return planId;'
    },
    outcomes: { success: ids.fetchDemands },
    code: 'EXTRACT_PLAN_ID',
    id: ids.extractPlanId,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [8] Fetch Planning Demands (BO) — child resource
  {
    metadata: {
      businessObjectCode: 'ORA_SCM_PLANNING_DEMANDGAPDEMANDS',
      functionName: 'getall_planningDemands',
      name: 'Fetch Planning Demands'
    },
    outcomes: { success: ids.analyzeGap },
    code: 'FETCH_PLANNING_DEMANDS',
    id: ids.fetchDemands,
    inputs: [{
      id: ids.fetchDemands + '_1',
      name: 'PlanId',
      type: 'string',
      value: '{{$context.$nodes.EXTRACT_PLAN_ID.$output.result}}'
    }],
    outputSpecification: '{}',
    type: 'BO_FUNCTION'
  },
  // [9] Analyze Gap (LLM) — uses real PlanningDemands fields
  {
    metadata: { name: 'Analyze Demand Supply Gap' },
    outcomes: { success: ids.checkSeverity },
    code: 'ANALYZE_DEMAND_SUPPLY_GAP',
    id: ids.analyzeGap,
    inputs: [{
      id: ids.analyzeGap + '_1',
      name: 'prompt',
      type: 'string',
      value: 'You are a supply chain planning analyst. Analyze the planning demands data and identify demand-supply gaps. Plan Header: {{$context.$nodes.LOOKUP_DEMAND_SUPPLY_PLAN.$output}}. Planning Demands: {{$context.$nodes.FETCH_PLANNING_DEMANDS.$output}}. Focus on UnmetDemandQuantity and DaysLate fields to assess gap severity. Classify as CRITICAL if any items have high UnmetDemandQuantity or are significantly past due. Classify as MODERATE if minor gaps exist. Classify as LOW if demand is mostly met. Return JSON matching the output specification.'
    }],
    outputSpecification: '{"type":"object","properties":{"GapSeverity":{"type":"string"},"TotalUnmetDemand":{"type":"number"},"ItemsAtRisk":{"type":"number"},"TopRiskItems":{"type":"string"},"Summary":{"type":"string"}}}',
    type: 'LLM'
  },
  // [10] Check Severity (Code)
  {
    metadata: {
      name: 'Check Gap Severity',
      returnType: 'string',
      sourceCode: 'let analysis = $context.$nodes.ANALYZE_DEMAND_SUPPLY_GAP.$output; let severity = analysis.GapSeverity; let result = severity === "CRITICAL" ? "true" : "false"; return result;'
    },
    outcomes: { success: ids.criticalCheck },
    code: 'CHECK_GAP_SEVERITY',
    id: ids.checkSeverity,
    inputs: [],
    outputSpecification: CODE_OUTPUT_SPEC,
    type: 'CODE'
  },
  // [11] Critical Gap? (If Condition)
  {
    metadata: { name: 'Critical Gap Check' },
    outcomes: { 'true': ids.sendAlert, 'false': ids.summarize },
    code: 'CRITICAL_GAP_CHECK',
    convergenceTargetId: 'end',
    id: ids.criticalCheck,
    inputs: [{
      id: ids.criticalCheck + '_1',
      name: 'condition',
      type: 'string',
      value: '{{$context.$nodes.CHECK_GAP_SEVERITY.$output.result}} == "true"'
    }],
    type: 'CONDITION'
  },
  // [12] Send Email Alert
  {
    metadata: { name: 'Send Gap Alert', type: 'GENERIC' },
    outcomes: { success: 'end' },
    code: 'SEND_GAP_ALERT',
    id: ids.sendAlert,
    inputs: [
      { id: ids.sendAlert + '_1', name: 'toList', type: 'string', value: 'alerts@example.com' },
      { id: ids.sendAlert + '_2', name: 'ccList', type: 'string' },
      { id: ids.sendAlert + '_3', name: 'subject', type: 'string', value: 'CRITICAL: Demand-Supply Gap Detected' },
      { id: ids.sendAlert + '_4', name: 'body', type: 'string', value: 'A critical demand-supply gap has been identified. Please review the plan immediately.' },
      { id: ids.sendAlert + '_5', name: 'attachments', type: 'object' }
    ],
    type: 'EMAIL'
  },
  // [13] Summarize (LLM)
  {
    metadata: { name: 'Summarize Balance' },
    outcomes: { success: 'end' },
    code: 'SUMMARIZE_BALANCE',
    id: ids.summarize,
    inputs: [{
      id: ids.summarize + '_1',
      name: 'prompt',
      type: 'string',
      value: 'Summarize the demand-supply gap analysis for the user. Analysis: {{$context.$nodes.ANALYZE_DEMAND_SUPPLY_GAP.$output}}. Include total unmet demand, number of at-risk items, and top risk items if any. Be concise.'
    }],
    type: 'LLM'
  }
];

const result = JSON.parse(JSON.stringify(real));
result.Specification.dataPipeline.pipelineNodes = nodes;
result.Specification.humanApprovalFlag = false;
result.Specification.dataPipeline.variables = [];

result.dependencies = {
  boFunctionNodes: [
    // BO 1: Plan Header Lookup
    {
      ObjectProperties: {
        jsonSchemaName: 'SupportedBusinessObject.objectProperties',
        jsonSchemaVersion: 1,
        tools: [{
          bodyTemplate: '',
          description: 'Get demand and supply plans',
          id: 0,
          isNew: true,
          name: 'getall_demandAndSupplyPlans',
          operationType: 'GET',
          parameterDefinitions: [{
            dataType: 'string',
            description: 'Query filter to search demand and supply plans',
            id: 1,
            isToken: true,
            name: 'q'
          }],
          resourcePath: '/fscmRestApi/resources/11.13.18.05/demandAndSupplyPlans?q={q}',
          resourceType: 'ADF_BC_FIXED_QUERY',
          sampleQueries: [],
          type: 'BUS_OBJECT',
          useNativeAuthentication: true
        }]
      },
      ObjectCode: 'ORA_SCM_PLANNING_DEMANDSUPPLYPLAN',
      Family: 'SCM',
      Product: 'PLANNING',
      ObjectSource: 'ADF_BC',
      Category: null,
      RestResourcePath: '/fscmRestApi/resources/11.13.18.05/demandAndSupplyPlans',
      RestResourceIdentifier: 'identifier_not_known',
      RestSupportedOperations: '{"allowedOperations": {"GET": true, "POST": true, "PATCH": true, "DELETE": true}}',
      ParentSupptObjectId: null,
      MandatoryFlag: false,
      SeededFlag: false,
      ObjectDisplayName: 'Demand Supply Plan Lookup',
      Name: 'Demand Supply Plan Lookup',
      Description: 'Look up demand and supply plans by name.',
      CreatedBy: 'SCM_IMPL',
      CreationDate: '2026-03-17T00:00:00.000+00:00'
    },
    // BO 2: Planning Demands (child resource)
    {
      ObjectProperties: {
        jsonSchemaName: 'SupportedBusinessObject.objectProperties',
        jsonSchemaVersion: 1,
        tools: [{
          bodyTemplate: '',
          description: 'Get planning demands for a demand and supply plan',
          id: 0,
          isNew: true,
          name: 'getall_planningDemands',
          operationType: 'GET',
          parameterDefinitions: [{
            dataType: 'string',
            description: 'Plan ID of the demand and supply plan',
            id: 1,
            isToken: true,
            name: 'PlanId'
          }],
          resourcePath: '/fscmRestApi/resources/11.13.18.05/demandAndSupplyPlans/{PlanId}/child/PlanningDemands',
          resourceType: 'ADF_BC_FIXED_QUERY',
          sampleQueries: [],
          type: 'BUS_OBJECT',
          useNativeAuthentication: true
        }]
      },
      ObjectCode: 'ORA_SCM_PLANNING_DEMANDGAPDEMANDS',
      Family: 'SCM',
      Product: 'PLANNING',
      ObjectSource: 'ADF_BC',
      Category: null,
      RestResourcePath: '/fscmRestApi/resources/11.13.18.05/demandAndSupplyPlans',
      RestResourceIdentifier: 'identifier_not_known',
      RestSupportedOperations: '{"allowedOperations": {"GET": true, "POST": true, "PATCH": true, "DELETE": true}}',
      ParentSupptObjectId: null,
      MandatoryFlag: false,
      SeededFlag: false,
      ObjectDisplayName: 'Planning Demands Lookup',
      Name: 'Planning Demands Lookup',
      Description: 'Fetch planning demands for a specific demand and supply plan to analyze unmet demand and gaps.',
      CreatedBy: 'SCM_IMPL',
      CreationDate: '2026-03-17T00:00:00.000+00:00'
    }
  ],
  agentNodes: [],
  workflowNodes: [],
  documentProcessorNodes: [],
  ragDocumentToolNodes: [],
  toolNodes: [],
  externalRestNodes: []
};

result.WorkflowCode = 'DEMAND_SUPPLY_GAP_ANALYZER_V2';
result.Name = 'Example Demand Supply Gap Analyzer v2';
result.Description = 'Analyzes demand-supply gaps using PlanningDemands data (UnmetDemandQuantity, DaysLate) and alerts on critical imbalances.';
result.Family = 'SCM';
result.Product = 'PLANNING';
result.partnerMetadata = { Description: 'Example Demand Supply Gap Analyzer v2', Name: 'Mitch Kunar' };

const fs = require('fs');
fs.writeFileSync('./DEMAND_SUPPLY_GAP_ANALYZER_V2.json', JSON.stringify(result, null, 2));
console.log('Done. 15 nodes (including START/END).');
console.log('BOs: 2 (Plan Header + PlanningDemands child)');
console.log('New node types: CONDITION, EMAIL');
console.log('Post-import: Add fields from specification on both BOs');
console.log('  BO1 (Plan Header): PlanName, PlanId, PlanType, PlanStatus, Description, HasRun');
console.log('  BO2 (PlanningDemands): Item, Organization, OrderQuantity, UnmetDemandQuantity, OrderTypeText, SuggestedDueDate, DaysLate, Customer, DemandPriority, FirmStatus, ScheduleName');
