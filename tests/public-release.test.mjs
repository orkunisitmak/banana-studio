import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { auditPublicRelease, inspectContent } from '../scripts/audit-public-release.mjs';

function initRepository(root) {
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-b', 'main');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.invalid');
  return git;
}

test('release auditing detects secrets without returning their values', () => {
  const secret = ['sk', 'proj', 'A'.repeat(40)].join('-');
  const findings = inspectContent('source.ts', Buffer.from(secret));
  assert.equal(findings[0].rule, 'provider-credential');
  assert.ok(!JSON.stringify(findings).includes(secret));
  assert.equal(inspectContent('.env.local', Buffer.from('EMPTY=')).at(0).rule, 'private-file');
  assert.deepEqual(inspectContent('.env.example', Buffer.from('OPENAI_API_KEY=\nSUPABASE_URL=\n')), []);
  const template = Buffer.from('# blank defaults\r\nSETTING=\r\n' + 'SETTING=anything\r\n'.repeat(10000));
  assert.deepEqual(inspectContent('.env.example', template), [{ path: '.env.example', rule: 'nonempty-environment-template' }]);
});

test('release auditing knows fal keys, SQLite sidecar files and Windows profiles, but not kebab-case names', () => {
  const rules = (name, text = '') => inspectContent(name, Buffer.from(text)).map(finding => finding.rule);
  const uuid = '12345678-1234-4234-8234-123456789abc';
  assert.deepEqual(rules('a.ts', `const key = '${[uuid, '0123456789abcdef'.repeat(2)].join(':')}'`), ['provider-credential']);
  assert.deepEqual(rules('a.ts', `cacheKey('${uuid}:4')`), []);
  assert.deepEqual(rules('a.css', `.${['task', 'list', 'item', 'checkbox', 'container', 'wrapper', 'large'].join('-')} {}`), []);
  for (const name of ['workspace.sqlite-wal', 'data/workspace.sqlite3-shm', 'data/old.db-journal']) assert.deepEqual(rules(name), ['private-file'], name);
  const windows = (user, separator = '\\') => ['C:', 'Users', user, 'banana'].join(separator);
  for (const path of [windows('someone'), windows('Ayşe Y', '\\\\'), windows('someone').toLowerCase()]) assert.deepEqual(rules('a.md', path), ['machine-path'], path);
  for (const path of [windows('runneradmin'), windows('<you>'), windows('%USERNAME%')]) assert.deepEqual(rules('a.md', path), [], path);
  const unix = user => ['', 'Users', user, 'banana'].join('/');
  assert.deepEqual(rules('a.md', unix('runner-someone')), ['machine-path']);
  assert.deepEqual(rules('a.md', unix('runner')), []);
});

test('fresh source scans reject unexpected private files and external symlinks', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-release-audit-'));
  try {
    await fs.writeFile(path.join(root, 'source.ts'), 'export const name = "Banana Studio";');
    assert.equal((await auditPublicRelease(root)).ok, true);
    await fs.writeFile(path.join(root, '.env.local'), 'OPENAI_API_KEY=');
    await fs.symlink(os.tmpdir(), path.join(root, 'external'),process.platform==='win32'?'junction':'dir');
    const result = await auditPublicRelease(root);
    assert.equal(result.ok, false);
    assert.deepEqual(result.findings.map(f => f.rule).sort(), ['private-file', 'unreviewed-symlink']);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('a pre-Git source copy cannot borrow history from its enclosing repository', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-source-copy-'));
  const root = path.join(base, 'copy');
  try {
    const git = initRepository(base);
    await fs.mkdir(root);
    await fs.writeFile(path.join(root, 'source.ts'), 'export {};');
    git('add', '.'); git('commit', '-m', 'Parent only');
    assert.deepEqual(await auditPublicRelease(root), { ok: true, files: 1, historyBlobs: 0, findings: [] });
    await assert.rejects(auditPublicRelease(root, { history: true }), /requires a Git repository/);
  } finally { await fs.rm(base, { recursive: true, force: true }); }
});

test('a tracked child path cannot make the audit follow a replaced directory', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-tracked-link-'));
  const root = path.join(base, 'repo');
  const assets = path.join(root, 'assets');
  const outside = path.join(base, 'outside');
  try {
    await fs.mkdir(assets, { recursive: true });
    const git = initRepository(root);
    await fs.writeFile(path.join(assets, 'page.txt'), 'clean');
    git('add', 'assets/page.txt');
    await fs.rename(assets, outside);
    await fs.writeFile(path.join(outside, 'page.txt'), ['sk', 'K'.repeat(40)].join('-'));
    await fs.symlink(outside, assets, process.platform === 'win32' ? 'junction' : 'dir');
    assert.deepEqual((await auditPublicRelease(root)).findings, [{ path: 'assets', rule: 'unreviewed-symlink' }]);
  } finally { await fs.rm(base, { recursive: true, force: true }); }
});

test('a linked checkout skips only its Git pointer, not private or tracked build files', async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-worktree-audit-'));
  const root = path.join(base, 'main');
  const linked = path.join(base, 'linked checkout');
  try {
    await fs.mkdir(root);
    const git = initRepository(root);
    await fs.writeFile(path.join(root, 'source.ts'), 'export const clean = true;');
    git('add', 'source.ts'); git('commit', '-m', 'Initial');
    git('worktree', 'add', '--detach', linked, 'HEAD');
    assert.deepEqual(await auditPublicRelease(linked, { history: true }), {
      ok: true, files: 1, historyBlobs: 1, findings: [],
    });

    await fs.mkdir(path.join(linked, 'dist'));
    await fs.writeFile(path.join(linked, 'dist', 'asset.js'), 'export {};');
    git('-C', linked, 'add', '-f', 'dist/asset.js');
    await fs.writeFile(path.join(linked, '.env.local'), 'EMPTY=');
    await fs.mkdir(path.join(linked, 'nested'));
    await fs.writeFile(path.join(linked, 'nested', '.git'), ['sk', 'B'.repeat(40)].join('-'));
    const report = await auditPublicRelease(linked);
    assert.equal(report.ok, false);
    assert.deepEqual(report.findings.map(f => `${f.rule}:${f.path}`).sort(), [
      'private-file:.env.local', 'provider-credential:nested/.git', 'tracked-build-product:dist/asset.js',
    ]);
  } finally { await fs.rm(base, { recursive: true, force: true }); }
});

test('a forged root gitfile or symlink cannot bypass the source scan', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-gitfile-audit-'));
  const admin = path.join(root, '.git');
  try {
    const fakePath = ['', 'home', 'synthetic-owner', 'missing-repository'].join('/');
    await fs.writeFile(admin, `gitdir: ${fakePath}\n`);
    assert.deepEqual((await auditPublicRelease(root)).findings, [{ path: '.git', rule: 'machine-path' }]);
    await fs.unlink(admin);
    await fs.symlink(os.tmpdir(), admin, process.platform === 'win32' ? 'junction' : 'dir');
    assert.deepEqual((await auditPublicRelease(root)).findings, [{ path: '.git', rule: 'unreviewed-symlink' }]);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('history checks deleted binary secrets after empty blobs and rejects oversized objects without leaking values', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-history-audit-'));
  try {
    const git = initRepository(root);
    const secret = ['sb', 'secret', 'A'.repeat(40)].join('_');
    await fs.writeFile(path.join(root, 'a-empty'), '');
    await fs.writeFile(path.join(root, 'b-large'), '');
    await fs.truncate(path.join(root, 'b-large'), 20 * 1024 * 1024 + 1);
    await fs.writeFile(path.join(root, 'source.ts'), secret);
    await fs.writeFile(path.join(root, 'z binary'), `\0\nblob 0\n\n${secret}\0`);
    git('add', '.'); git('commit', '-m', 'Initial');
    git('rm', 'b-large', 'z binary');
    await fs.writeFile(path.join(root, 'source.ts'), 'export const clean = true;');
    git('add', '.'); git('commit', '-m', 'Remove secrets');
    assert.equal((await auditPublicRelease(root)).ok, true);
    const result = await auditPublicRelease(root, { history: true });
    assert.equal(result.ok, false);
    assert.equal(result.historyBlobs, 4);
    assert.ok(!JSON.stringify(result).includes(secret));
    for (const name of ['source.ts', 'z binary', 'b-large']) {
      const object = git('rev-parse', `HEAD^:${name}`).toString().trim();
      const rule = name === 'b-large' ? 'oversized-history-object' : 'provider-credential';
      assert.ok(result.findings.some(f => f.rule === rule && f.path === name && f.object === object));
    }
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('local replacements cannot hide deleted data and shallow history cannot be approved', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-history-boundary-'));
  try {
    const git = initRepository(root);
    const secret = ['sk', 'X'.repeat(40)].join('-');
    await fs.writeFile(path.join(root, 'old.key'), secret);
    git('add', '-f', 'old.key'); git('commit', '-m', 'Before');
    const original = git('rev-parse', 'HEAD:old.key').toString().trim();
    git('rm', 'old.key');
    await fs.writeFile(path.join(root, 'clean.txt'), 'clean');
    git('add', 'clean.txt'); git('commit', '-m', 'After');
    git('replace', original, git('rev-parse', 'HEAD:clean.txt').toString().trim());
    git('replace', '--graft', 'HEAD');
    const report = await auditPublicRelease(root, { history: true });
    assert.ok(report.findings.some(f => f.history && f.rule === 'private-file' && f.path === 'old.key'));
    assert.ok(report.findings.some(f => f.object === original && f.rule === 'provider-credential'));
    assert.ok(!JSON.stringify(report).includes(secret));

    await fs.writeFile(path.join(root, '.git', 'shallow'), git('rev-parse', 'HEAD'));
    assert.equal((await auditPublicRelease(root)).ok, true);
    await assert.rejects(auditPublicRelease(root, { history: true }), /requires a complete Git repository/);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('history checks every historical path even for blobs reused under clean names', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-history-paths-'));
  try {
    const git = initRepository(root);
    const content = 'SETTING=not-empty\n';
    await fs.mkdir(path.join(root, 'dist'));
    for (const name of ['.env.example', 'dist/old.js', 'old.key', 'clean.txt']) {
      await fs.writeFile(path.join(root, name), content);
    }
    git('add', '-f', '.'); git('commit', '-m', 'Shared contents');
    git('rm', '.env.example', 'dist/old.js', 'old.key'); git('commit', '-m', 'Keep only clean name');
    const result = await auditPublicRelease(root, { history: true });
    assert.equal(result.historyBlobs, 1);
    assert.ok(result.findings.some(f => f.history && f.rule === 'tracked-build-product' && f.path === 'dist/old.js'));
    assert.ok(result.findings.some(f => f.history && f.rule === 'private-file' && f.path === 'old.key'));
    assert.ok(result.findings.some(f => f.object && f.rule === 'nonempty-environment-template' && f.path === '.env.example'));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});

test('large history listings reach later batches and paths on another ref', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'banana-history-stream-'));
  try {
    initRepository(root);
    // A long shared prefix grows both Git listings past 1 MiB without checking out long paths.
    const prefix = `${'p'.repeat(200)}/`.repeat(5);
    const secret = ['sk', 'proj', 'C'.repeat(40)].join('-');
    const records = ['commit refs/heads/archive', 'committer Test <test@example.invalid> 1234567890 +0000', 'data 7', 'Archive'];
    for (let i = 0; i < 1100; i++) {
      const body = String(i);
      records.push(`M 100644 inline ${prefix}${i}.txt`, `data ${body.length}`, body);
    }
    records.push('M 100644 inline z last.key', `data ${secret.length}`, secret, '', 'done', '');
    execFileSync('git', ['fast-import', '--quiet'], { cwd: root, input: records.join('\n'), stdio: 'pipe' });
    const result = await auditPublicRelease(root, { history: true });
    assert.equal(result.historyBlobs, 1101);
    assert.ok(result.findings.some(f => f.history && f.path === 'z last.key' && f.rule === 'private-file'));
    assert.ok(result.findings.some(f => f.object && f.path === 'z last.key' && f.rule === 'provider-credential'));
    assert.ok(!JSON.stringify(result).includes(secret));
  } finally { await fs.rm(root, { recursive: true, force: true }); }
});
