const fs = require('fs');
const path = require('path');
const https = require('https');

const BASE_URL = 'https://your-pod.example.oraclecloud.com';
const API_PATH = '/fscmRestApi/resources/11.13.18.05';
const AUTH = Buffer.from('SCM_IMPL:YCs7#3i#').toString('base64');
const OUTPUT_DIR = path.join(__dirname, '..', 'describe-catalog');

// Read resource names from the root describe
const rootDescribe = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fusion-describe-root.json'), 'utf8'));
const allResources = Object.keys(rootDescribe.Resources).sort();

console.log(`Total resources to crawl: ${allResources.length}`);

// Create output directory
if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });

// Track progress
const progressFile = path.join(OUTPUT_DIR, '_progress.json');
let completed = {};
if (fs.existsSync(progressFile)) {
  completed = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
}

function fetchDescribe(resourceName) {
  return new Promise((resolve, reject) => {
    const url = `${BASE_URL}${API_PATH}/${resourceName}/describe`;
    const urlObj = new URL(url);

    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: 'GET',
      headers: {
        'Authorization': `Basic ${AUTH}`,
        'Accept': 'application/json',
      },
      timeout: 30000,
    };

    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => {
        if (res.statusCode === 200) {
          resolve(data);
        } else {
          reject(new Error(`HTTP ${res.statusCode} for ${resourceName}`));
        }
      });
    });

    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error(`Timeout for ${resourceName}`)); });
    req.end();
  });
}

function extractFields(rawDescribe) {
  // Unwrap Resources wrapper: { Resources: { resourceName: { attributes: [...], children: {...} } } }
  let describe = rawDescribe;
  if (describe.Resources) {
    const keys = Object.keys(describe.Resources);
    if (keys.length > 0) {
      describe = describe.Resources[keys[0]];
    }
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

  // Extract attributes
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

  // Extract children with their fields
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

  // Extract actions
  if (describe.actions) {
    for (const action of Object.keys(describe.actions)) {
      result.actions.push(action);
    }
  }

  return result;
}

async function crawl() {
  const remaining = allResources.filter(r => !completed[r]);
  console.log(`Already completed: ${Object.keys(completed).length}`);
  console.log(`Remaining: ${remaining.length}`);

  let successCount = Object.keys(completed).filter(k => completed[k] === 'ok').length;
  let errorCount = Object.keys(completed).filter(k => completed[k] !== 'ok').length;

  for (let i = 0; i < remaining.length; i++) {
    const resource = remaining[i];
    const progress = `[${Object.keys(completed).length + 1}/${allResources.length}]`;

    try {
      const raw = await fetchDescribe(resource);
      const parsed = JSON.parse(raw);
      const extracted = extractFields(parsed);

      // Save raw describe
      const rawDir = path.join(OUTPUT_DIR, 'raw');
      if (!fs.existsSync(rawDir)) fs.mkdirSync(rawDir, { recursive: true });
      fs.writeFileSync(path.join(rawDir, `${resource}.json`), raw);

      // Save extracted fields
      const fieldsDir = path.join(OUTPUT_DIR, 'fields');
      if (!fs.existsSync(fieldsDir)) fs.mkdirSync(fieldsDir, { recursive: true });
      fs.writeFileSync(path.join(fieldsDir, `${resource}.json`), JSON.stringify(extracted, null, 2));

      completed[resource] = 'ok';
      successCount++;
      console.log(`${progress} ✓ ${resource} (${extracted.attributes.length} fields, ${extracted.children.length} children)`);
    } catch (err) {
      completed[resource] = err.message;
      errorCount++;
      console.log(`${progress} ✗ ${resource}: ${err.message}`);
    }

    // Save progress every 10 resources
    if (i % 10 === 0) {
      fs.writeFileSync(progressFile, JSON.stringify(completed, null, 2));
    }

    // Small delay to avoid overwhelming the server
    await new Promise(r => setTimeout(r, 200));
  }

  // Final save
  fs.writeFileSync(progressFile, JSON.stringify(completed, null, 2));

  console.log(`\nDone!`);
  console.log(`Success: ${successCount}`);
  console.log(`Errors: ${errorCount}`);
  console.log(`Total: ${allResources.length}`);

  // Build summary index
  buildIndex();
}

function buildIndex() {
  const fieldsDir = path.join(OUTPUT_DIR, 'fields');
  if (!fs.existsSync(fieldsDir)) return;

  const index = {};
  const files = fs.readdirSync(fieldsDir).filter(f => f.endsWith('.json'));

  for (const file of files) {
    const resource = file.replace('.json', '');
    const data = JSON.parse(fs.readFileSync(path.join(fieldsDir, file), 'utf8'));
    index[resource] = {
      description: data.description,
      fieldCount: data.attributes.length,
      fields: data.attributes.map(a => a.name),
      children: data.children.map(c => c.name),
      actions: data.actions,
    };
  }

  fs.writeFileSync(
    path.join(OUTPUT_DIR, 'index.json'),
    JSON.stringify(index, null, 2)
  );
  console.log(`Index built: ${Object.keys(index).length} resources`);
}

crawl().catch(console.error);
