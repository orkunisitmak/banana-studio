import fs from 'node:fs/promises';
import { devNull } from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rules = [
  // Only "sk-" needs a left boundary: names such as "task-…", "disk-…" or "dark-sk-…" contain it.
  // A fal.ai key is "<uuid>:<32 hex digits>".
  ['provider-credential', /(?:(?<![A-Za-z0-9_-])sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{30,}|AIza[A-Za-z0-9_-]{30,}|sb_(?:secret|publishable)_[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|(?<![0-9a-f])[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:[0-9a-f]{32}(?![0-9a-f]))/],
  ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
  ['live-project-address', /https:\/\/[a-z]{20}\.supabase\.co\b/],
  ['machine-path', /\/(?:Users|home)\/(?!(?:runner|user|example)\/)[A-Za-z0-9_.-]+\//],
  // Windows profile names can hold spaces and any letter; JSON and source text double the backslash.
  ['machine-path', /\b[a-z]:\\{1,2}users\\{1,2}(?!(?:runner|runneradmin|user|example|public)\\)[\p{L}\p{N}_. -]+\\/iu],
  ['signed-media-link', /https?:\/\/[^\s"'<>]+\/storage\/v1\/(?:object|render\/image)\/sign\/[^\s"'<>]+[?&]token=[A-Za-z0-9_.-]{25,}/],
];
const forbiddenPath = /(?:^|\/)(?:\.env(?:\..*)?|outputs?|\.local-runtime|\.local-data|\.vercel|\.DS_Store)(?:\/|$)|\.(?:p12|pfx|p8|pem|key|csr|cer|crt|provisionprofile|(?:sqlite3?|db)(?:-(?:wal|shm|journal))?|log|dmg|zip)$/i;
const ignoredDirectories = new Set(['node_modules', 'dist', '.build', 'DerivedData', 'release-artifacts', 'bin', 'obj']);
const maxBlobBytes = 20 * 1024 * 1024;
const maxBatchObjects = 1024;

function inspectPath(name) {
  const findings = [];
  if (name !== '.env.example' && forbiddenPath.test(name)) findings.push({ path: name, rule: 'private-file' });
  if (/(?:^|\/)(?:node_modules|dist|dist-ssr|\.build|DerivedData|release-artifacts)(?:\/|$)|^desktop\/windows\/(?:bin|obj)\//.test(name)) findings.push({ path: name, rule: 'tracked-build-product' });
  return findings;
}

/** Reports rule IDs and paths only. Never print matching credential values. */
export function inspectContent(name, bytes) {
  return inspectBlob(name, bytes, false);
}

function inspectBlob(name, bytes, usedAsTemplate) {
  const findings = inspectPath(name);
  const text = bytes.toString('utf8');
  for (const [rule, pattern] of rules) if (pattern.test(text)) findings.push({ path: name, rule });
  if (name === '.env.example' || usedAsTemplate) {
    // A shared template blob may contain millions of lines. Report each rule just once.
    for (const [line] of text.matchAll(/[^\n]+/g)) {
      if (/^\s*(?:#|$)/.test(line) || /^[A-Z][A-Z0-9_]*=\s*$/.test(line)) continue;
      findings.push({ path: '.env.example', rule: 'nonempty-environment-template' });
      break;
    }
  }
  for (const token of text.matchAll(/\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{15,}\b/g)) {
    try {
      const payload = JSON.parse(Buffer.from(token[0].split('.')[1], 'base64url').toString());
      if (payload.role || payload.sub || payload.session_id) {
        findings.push({ path: name, rule: 'embedded-session-or-api-jwt' });
        break;
      }
    } catch { /* Not a JWT. */ }
  }
  return findings;
}

// Keep filenames and object lists streaming; only individual cat-file batches have a size limit.
async function gitRecords(git, args, separator, visit) {
  const child = spawn('git', args, { ...git, stdio: ['ignore', 'pipe', 'ignore'] });
  const completed = new Promise(resolve => {
    child.once('error', () => resolve(false));
    child.once('close', code => resolve(code === 0));
  });
  let pending = '';
  try {
    for await (const chunk of child.stdout.setEncoding('utf8')) {
      const records = (pending + chunk).split(separator);
      pending = records.pop();
      for (const record of records) if (record) visit(record);
    }
    if (!await completed || pending) throw new Error('Incomplete Git release audit.');
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

async function repositoryFor(root, admin) {
  // A pre-Git source copy must never borrow a parent repository or a caller's index.
  if (!admin || (!admin.isDirectory() && !admin.isFile())) return;
  if (admin.isFile()) {
    const file = path.join(root, '.git');
    if ((await fs.lstat(file)).size > 1024 * 1024) return; // Git's gitfile size limit.
    if (!/^gitdir: [^\0\r\n]+(?:\r?\n)?$/.test(await fs.readFile(file, 'utf8'))) return;
  }
  const env = { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_GRAFT_FILE: devNull, GIT_NO_LAZY_FETCH: '1' };
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_SHALLOW_FILE',
    'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE']) delete env[key];
  const git = { cwd: root, env };
  // A gitfile must actually resolve, not merely resemble a worktree pointer.
  const { status, error } = spawnSync('git', ['rev-parse', '--resolve-git-dir', '.git'], { ...git, stdio: 'ignore' });
  if (error || status === null) throw new Error('Could not identify Git metadata.');
  if (status === 0) return git;
}

async function sourceFiles(root, entries, admin) {
  const files = new Set();
  async function walk(relative, children) {
    for (const entry of children) {
      if (entry === admin || (entry.isDirectory() && ignoredDirectories.has(entry.name))) continue;
      const name = path.posix.join(relative, entry.name);
      if (entry.isDirectory()) await walk(name, await fs.readdir(path.join(root, name), { withFileTypes: true }));
      else files.add(name);
    }
  }
  await walk('', entries);
  return files;
}

// A tracked file can be missing from the walk because a directory became a symlink.
// Report the link itself rather than reading a path outside the release tree.
async function trackedPath(root, name) {
  for (let i = name.indexOf('/'); i >= 0; i = name.indexOf('/', i + 1)) {
    const parent = name.slice(0, i);
    if ((await fs.lstat(path.join(root, parent))).isSymbolicLink()) return parent;
  }
  return name;
}

async function auditHistoryPaths(git, findings) {
  // rev-list only supplies one name per object. Check every name, including renames
  // and merge results, and remember blobs used as templates under any other name.
  const flagged = new Set();
  const templates = new Set();
  let oid;
  await gitRecords(git, ['log', '--all', '--root', '-m', '--raw', '--no-color', '--no-show-signature', '--no-renames', '--no-abbrev', '--format=', '-z'], '\0', record => {
    if (!oid) {
      const header = /^:[0-7]{6} [0-7]{6} [0-9a-f]+ ([0-9a-f]+) [ADMT]$/.exec(record.trim());
      if (!header) throw new Error('Invalid Git path metadata.');
      oid = header[1];
      return;
    }
    if (record === '.env.example') templates.add(oid);
    if (!flagged.has(record)) {
      for (const finding of inspectPath(record)) {
        findings.push({ ...finding, history: true });
        flagged.add(record);
      }
    }
    oid = undefined;
  });
  if (oid) throw new Error('Missing Git history path.');
  return templates;
}

function catFile(git, mode, objects, bodyBytes = 0) {
  // SHA-256 ID, type, decimal size and both delimiters fit in 128 bytes per object.
  const { status, error, stdout } = spawnSync('git', ['cat-file', mode], {
    ...git, input: objects.map(item => item.oid).join('\n') + '\n',
    maxBuffer: bodyBytes + objects.length * 128, stdio: ['pipe', 'pipe', 'ignore'],
  });
  // Never propagate an error containing Git's stdout (which may include credentials).
  if (error || status !== 0) throw new Error('Could not read Git history objects.');
  return stdout;
}

function auditObjectBatch(git, objects, templates, findings) {
  const rows = catFile(git, '--batch-check', objects).toString('utf8').split('\n');
  if (rows.length !== objects.length + 1 || rows.pop() !== '') throw new Error('Incomplete Git object metadata.');

  const blobs = [];
  let bodyBytes = 0;
  let inspected = 0;
  function flush() {
    if (!blobs.length) return;
    const data = catFile(git, '--batch', blobs, bodyBytes);
    let offset = 0;
    for (const { oid, name, size } of blobs) {
      // Binary payloads can contain arbitrary newlines, NULs and header-like text.
      const header = `${oid} blob ${size}\n`;
      const start = offset + header.length;
      const end = start + size;
      if (data.toString('utf8', offset, start) !== header || data[end] !== 10) throw new Error('Invalid Git blob frame.');
      const matches = inspectBlob(name, data.subarray(start, end), templates.has(oid));
      for (const finding of matches) findings.push({ ...finding, object: oid });
      offset = end + 1;
      inspected++;
    }
    if (offset !== data.length) throw new Error('Unexpected Git blob data.');
    blobs.length = 0;
    bodyBytes = 0;
  }

  for (const [index, { oid, name }] of objects.entries()) {
    const match = /^([0-9a-f]+) (blob|tree|commit|tag) (\d+)$/.exec(rows[index]);
    if (!match || match[1] !== oid) throw new Error('Invalid Git object metadata.');
    if (match[2] !== 'blob') continue;
    const size = Number(match[3]);
    if (size > maxBlobBytes) {
      findings.push({ path: name, object: oid, rule: 'oversized-history-object' });
      continue;
    }
    if (bodyBytes + size > maxBlobBytes) flush();
    blobs.push({ oid, name, size });
    bodyBytes += size;
  }
  flush();
  return inspected;
}

async function auditHistory(git, findings) {
  // Both log and rev-list silently stop at shallow boundaries with exit status zero.
  const { status, stdout } = spawnSync('git', ['rev-parse', '--is-shallow-repository'], {
    ...git, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (status !== 0 || stdout.trim() !== 'false') throw new Error('Release history requires a complete Git repository.');
  const templates = await auditHistoryPaths(git, findings);
  const objects = [];
  let count = 0;
  await gitRecords(git, ['rev-list', '--objects', '--all'], '\n', record => {
    const space = record.indexOf(' ');
    const oid = space < 0 ? record : record.slice(0, space);
    if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(oid)) throw new Error('Invalid Git object ID.');
    objects.push({ oid, name: space < 0 ? oid : record.slice(space + 1) || oid });
    if (objects.length === maxBatchObjects) {
      count += auditObjectBatch(git, objects, templates, findings);
      objects.length = 0;
    }
  });
  if (objects.length) count += auditObjectBatch(git, objects, templates, findings);
  return count;
}

export async function auditPublicRelease(root, { history = false } = {}) {
  root = path.resolve(root);
  const findings = [];
  const entries = await fs.readdir(root, { withFileTypes: true });
  const admin = entries.find(entry => entry.name === '.git');
  const git = await repositoryFor(root, admin);
  if (history && !git) throw new Error('Release history requires a Git repository.');
  const files = await sourceFiles(root, entries, git ? admin : undefined);
  // Always include tracked paths, even inside otherwise ignored directories.
  if (git) {
    const skipped = new Set();
    await gitRecords(git, ['ls-files', '-z'], '\0', name => { if (!files.has(name)) skipped.add(name); });
    for (const name of skipped) files.add(await trackedPath(root, name));
  }
  for (const name of files) {
    const file = path.join(root, name);
    const stat = await fs.lstat(file);
    if (stat.isSymbolicLink()) { findings.push({ path: name, rule: 'unreviewed-symlink' }); continue; }
    if (!stat.isFile()) { findings.push({ path: name, rule: 'unreviewed-special-file' }); continue; }
    for (const finding of inspectContent(name, await fs.readFile(file))) findings.push(finding);
  }
  const historyBlobs = history ? await auditHistory(git, findings) : 0;
  return { ok: findings.length === 0, files: files.size, historyBlobs, findings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const target = process.argv.slice(2).find(arg => !arg.startsWith('--')) || process.cwd();
    const report = await auditPublicRelease(target, { history: process.argv.includes('--history') });
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    process.exitCode = report.ok ? 0 : 1;
  } catch { process.stderr.write('Public release audit could not complete. Nothing was approved for publication.\n'); process.exitCode = 1; }
}
