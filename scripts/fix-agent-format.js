const fs = require('fs');
const path = require('path');

const files = [
  'agents/receiving-discrepancy/RECEIVING_DISCREPANCY_HANDLER.json',
  'agents/inventory-aging/INVENTORY_AGING_DEAD_STOCK_ADVISOR.json',
  'agents/interorg-transfer-optimizer/INTERORG_TRANSFER_OPTIMIZER.json',
];

function toUpperSnake(label) {
  return (label || 'UNKNOWN')
    .replace(/[^a-zA-Z0-9\s]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .toUpperCase();
}

const CODE_OUTPUT_SPEC = '{"$schema":"http://json-schema.org/draft-04/schema#","type":"object","properties":{"result":{"type":"object"},"timeout":{"type":"boolean"},"error":{"type":"string"}},"required":["output","timeout","error"]}';

function fixAgent(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const nodes = raw.Specification?.dataPipeline?.pipelineNodes || [];

  const fixedNodes = nodes.map(n => {
    const fixed = { ...n };

    // Add code field from label
    if (!fixed.code) {
      if (fixed.id === 'start') fixed.code = 'START';
      else if (fixed.id === 'end') fixed.code = 'END';
      else fixed.code = toUpperSnake(fixed.label || fixed.metadata?.name || '');
    }

    // Fix metadata.name from label
    if (!fixed.metadata) fixed.metadata = {};
    if (!fixed.metadata.name && fixed.label) fixed.metadata.name = fixed.label;
    if (fixed.id === 'start') { fixed.metadata.description = 'Start of data pipeline'; fixed.metadata.name = 'Start'; }
    if (fixed.id === 'end') { fixed.metadata.description = 'End of data pipeline'; fixed.metadata.name = 'End'; }

    // Fix outcomes: convert array [{label, targetId}] to object {key: targetId}
    if (Array.isArray(fixed.outcomes)) {
      const outObj = {};
      for (const o of fixed.outcomes) {
        if (o.label === 'onSuccess' || o.label === 'success') {
          outObj.success = o.targetId;
        } else {
          outObj[o.label] = o.targetId;
        }
      }
      fixed.outcomes = outObj;
    }

    // Fix CODE nodes
    if (fixed.type === 'CODE') {
      fixed.inputs = [];
      if (!fixed.outputSpecification || fixed.outputSpecification === ' ') {
        fixed.outputSpecification = CODE_OUTPUT_SPEC;
      }
      // Fix sourceCode: convert function main() format to flat format
      if (fixed.metadata?.sourceCode && fixed.metadata.sourceCode.includes('function main')) {
        // Extract the body, rewrite as flat single-line
        const src = fixed.metadata.sourceCode;
        // Try to extract the meaningful logic
        const bodyMatch = src.match(/function\s+main\s*\([^)]*\)\s*\{([\s\S]*)\}/);
        if (bodyMatch) {
          let body = bodyMatch[1].trim();
          // Replace input.pipelineData['id'] with $context.$nodes.CODE.$output
          body = body.replace(/input\.pipelineData\['([^']+)'\]/g, (match, id) => {
            const refNode = nodes.find(n => n.id === id);
            const refCode = refNode ? toUpperSnake(refNode.label || '') : 'UNKNOWN';
            return `$context.$nodes.${refCode}.$output`;
          });
          // Collapse to single line
          body = body.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
          fixed.metadata.sourceCode = body;
        }
      }
      if (!fixed.metadata.returnType) fixed.metadata.returnType = 'object';
    }

    // Fix BO_FUNCTION nodes
    if (fixed.type === 'BO_FUNCTION') {
      fixed.outputSpecification = '{}';
    }

    // Fix LLM nodes - ensure prompt input
    if (fixed.type === 'LLM') {
      if (fixed.inputs && fixed.inputs.length > 0) {
        // Fix input references: replace pipelineData references with expression syntax
        for (const inp of fixed.inputs) {
          if (inp.value && typeof inp.value === 'string') {
            inp.value = inp.value.replace(/\{\{pipelineData\['([^']+)'\]([^}]*)\}\}/g, (match, id, rest) => {
              const refNode = nodes.find(n => n.id === id);
              const refCode = refNode ? toUpperSnake(refNode.label || '') : 'UNKNOWN';
              return `{{$context.$nodes.${refCode}.$output${rest}}}`;
            });
          }
        }
      }
    }

    // Fix SWITCH nodes
    if (fixed.type === 'SWITCH') {
      if (!fixed.convergenceTargetId) fixed.convergenceTargetId = 'end';
      // Ensure caseExpression input
      if (fixed.inputs && fixed.inputs.length > 0) {
        fixed.inputs[0].name = 'caseExpression';
      }
    }

    // Fix CONDITION nodes
    if (fixed.type === 'CONDITION') {
      if (!fixed.convergenceTargetId) fixed.convergenceTargetId = 'end';
    }

    // Fix RETURN nodes
    if (fixed.type === 'RETURN') {
      if (!fixed.convergenceTargetId) fixed.convergenceTargetId = 'end';
      fixed.outcomes = {};
    }

    // Fix HUMAN nodes
    if (fixed.type === 'HUMAN') {
      if (fixed.inputs && fixed.inputs[0]) {
        delete fixed.inputs[0].id; // HUMAN inputs must NOT have id
      }
    }

    // Fix EMAIL nodes - ensure 5 inputs
    if (fixed.type === 'EMAIL') {
      if (!fixed.metadata.type) fixed.metadata.type = 'GENERIC';
    }

    // Remove non-standard fields
    delete fixed.label;

    return fixed;
  });

  raw.Specification.dataPipeline.pipelineNodes = fixedNodes;

  // Check humanApprovalFlag
  const hasHuman = fixedNodes.some(n => n.type === 'HUMAN');
  raw.Specification.humanApprovalFlag = hasHuman;

  fs.writeFileSync(filePath, JSON.stringify(raw, null, 2));
  console.log(`Fixed: ${path.basename(filePath)} (${fixedNodes.length} nodes)`);
}

for (const file of files) {
  try {
    fixAgent(file);
  } catch (err) {
    console.log(`Error fixing ${file}: ${err.message}`);
  }
}
