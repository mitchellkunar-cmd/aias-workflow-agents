const fs = require('fs');
const path = require('path');

const RAW_DIR = path.join(__dirname, '..', 'describe-catalog', 'raw');
const FIELDS_DIR = path.join(__dirname, '..', 'describe-catalog', 'fields');
const CATALOG_DIR = path.join(__dirname, '..', 'describe-catalog');

if (!fs.existsSync(FIELDS_DIR)) fs.mkdirSync(FIELDS_DIR, { recursive: true });

function extractFields(rawDescribe) {
  let describe = rawDescribe;
  if (describe.Resources) {
    const keys = Object.keys(describe.Resources);
    if (keys.length > 0) describe = describe.Resources[keys[0]];
  }

  const result = {
    name: describe.name || describe.titlePlural || '',
    description: describe.description || '',
    group: describe.group || '',
    subgroup: describe.subgroup || '',
    attributes: [],
    children: [],
    actions: [],
  };

  if (describe.attributes) {
    for (const attr of describe.attributes) {
      result.attributes.push({
        name: attr.name,
        type: attr.type,
        description: attr.description || '',
        required: attr.required || false,
        updatable: attr.updatable || false,
        queryable: attr.queryable || false,
      });
    }
  }

  if (describe.children) {
    for (const child of Object.keys(describe.children)) {
      const childDesc = describe.children[child];
      const childAttrs = childDesc.attributes || [];
      result.children.push({
        name: child,
        description: childDesc.description || '',
        attributeCount: childAttrs.length,
        attributes: childAttrs.map(a => ({ name: a.name, type: a.type, description: a.description || '' })),
      });
    }
  }

  if (describe.actions) {
    for (const action of Object.keys(describe.actions)) {
      result.actions.push(action);
    }
  }

  return result;
}

// Re-parse all raw files
const files = fs.readdirSync(RAW_DIR).filter(f => f.endsWith('.json'));
console.log(`Re-parsing ${files.length} raw describe files...`);

let withFields = 0;
let totalFields = 0;
let totalChildren = 0;

for (const file of files) {
  const resource = file.replace('.json', '');
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(RAW_DIR, file), 'utf8'));
    const extracted = extractFields(raw);
    fs.writeFileSync(path.join(FIELDS_DIR, file), JSON.stringify(extracted, null, 2));

    if (extracted.attributes.length > 0) {
      withFields++;
      totalFields += extracted.attributes.length;
      totalChildren += extracted.children.length;
    }
  } catch (err) {
    console.log(`Error parsing ${resource}: ${err.message}`);
  }
}

console.log(`\nDone re-parsing.`);
console.log(`Resources with fields: ${withFields} / ${files.length}`);
console.log(`Total fields: ${totalFields}`);
console.log(`Total child resources: ${totalChildren}`);

// Build index
const index = {};
const fieldFiles = fs.readdirSync(FIELDS_DIR).filter(f => f.endsWith('.json'));
for (const file of fieldFiles) {
  const resource = file.replace('.json', '');
  const data = JSON.parse(fs.readFileSync(path.join(FIELDS_DIR, file), 'utf8'));
  if (data.attributes.length > 0) {
    index[resource] = {
      description: data.description,
      group: data.group,
      subgroup: data.subgroup,
      fieldCount: data.attributes.length,
      fields: data.attributes.map(a => a.name),
      children: data.children.map(c => ({ name: c.name, fieldCount: c.attributeCount })),
      actions: data.actions,
    };
  }
}

fs.writeFileSync(path.join(CATALOG_DIR, 'index.json'), JSON.stringify(index, null, 2));
console.log(`Index built: ${Object.keys(index).length} resources with fields`);
