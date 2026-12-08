// Fails if the frontend bundle (dist/) or tracked project files contain secrets or server-only code.
//   npm run build && npm run check:secrets
// Optional: SECRET_VALUES="value1,value2" to also search for concrete secret values.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = process.cwd();
const problems = [];

function walk(dir, skip = new Set()) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) out.push(...walk(p, skip));
    else out.push(p);
  }
  return out;
}

// 1) Client bundle must not contain server-only code or secret names/values.
const distFiles = walk(join(root, 'dist'));
const forbiddenInBundle = [/scryptSync/, /createHmac/, /SESSION_SECRET/, /RESEARCHER_PASSWORD/, /token_hash/, /@netlify\/blobs/, /handleApi/, /scrypt\.\d+\.\d+\.\d+\./];
const values = (process.env.SECRET_VALUES ?? '').split(',').map((s) => s.trim()).filter((s) => s.length >= 8);
for (const f of distFiles) {
  const text = readFileSync(f, 'utf8');
  for (const re of forbiddenInBundle) if (re.test(text)) problems.push(`dist: ${relative(root, f)} contains ${re}`);
  for (const v of values) if (text.includes(v)) problems.push(`dist: ${relative(root, f)} contains a secret value`);
}

// 2) Project files (what would be committed) must not contain password hashes or secret values.
const skip = new Set(['node_modules', 'dist', '.git', '.local-data', '.netlify', 'e2e-output', 'e2e-remote-output', '__pycache__', '.env.local', '.env']);
const projectFiles = walk(root, skip).filter((f) => !/\.(png|jpg|zip|pdf)$/i.test(f));
for (const f of projectFiles) {
  const text = readFileSync(f, 'utf8');
  if (/[A-Za-z0-9_.-]+:scrypt\.\d{4,7}\.\d+\.\d+\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{30,}/.test(text)) problems.push(`project: ${relative(root, f)} contains a password hash`);
  for (const v of values) if (text.includes(v)) problems.push(`project: ${relative(root, f)} contains a secret value`);
}

if (problems.length) {
  console.error('SECRET CHECK FAILED\n' + problems.join('\n'));
  process.exit(1);
}
console.log(`SECRET CHECK PASSED (${distFiles.length} bundle files, ${projectFiles.length} project files scanned${values.length ? `, ${values.length} concrete value(s) searched` : ''})`);
