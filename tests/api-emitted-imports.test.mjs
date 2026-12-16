import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
const tscBin = require.resolve('typescript/bin/tsc');

const TS_EXTENSIONS = /\.[mc]?tsx?$/i;
const RELATIVE_SPECIFIER = /^\.\.?\//;

function walkFiles(dir, predicate, results = []) {
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(fullPath, predicate, results);
    } else if (predicate(fullPath, entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function collectRelativeSpecifiers(filePath, scriptKind) {
  const sourceText = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true, scriptKind);
  const specifiers = [];

  const record = (node, text) => {
    if (!RELATIVE_SPECIFIER.test(text)) return;
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    specifiers.push({ specifier: text, line: line + 1 });
  };

  const visit = (node) => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      record(node.moduleSpecifier, node.moduleSpecifier.text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      record(node.argument.literal, node.argument.literal.text);
    } else if (
      ts.isCallExpression(node)
      && node.expression.kind === ts.SyntaxKind.ImportKeyword
      && node.arguments.length > 0
      && ts.isStringLiteral(node.arguments[0])
    ) {
      record(node.arguments[0], node.arguments[0].text);
    } else if (ts.isExternalModuleReference(node) && ts.isStringLiteral(node.expression)) {
      record(node.expression, node.expression.text);
    }
    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
  return specifiers;
}

function toPosixRelative(baseDir, filePath) {
  return path.relative(baseDir, filePath).split(path.sep).join('/');
}

test('API and shared TypeScript modules forbid relative .ts/.tsx specifiers and api/tsconfig disables allowImportingTsExtensions', () => {
  const apiTsConfigPath = path.join(root, 'api/tsconfig.json');
  const parsed = ts.readConfigFile(apiTsConfigPath, p => fs.readFileSync(p, 'utf8'));
  assert.equal(parsed.error, undefined, 'api/tsconfig.json must parse cleanly');
  assert.equal(
    parsed.config?.compilerOptions?.allowImportingTsExtensions,
    false,
    'api/tsconfig.json must explicitly set compilerOptions.allowImportingTsExtensions to false',
  );

  const files = [
    ...walkFiles(path.join(root, 'api'), (_full, name) => TS_EXTENSIONS.test(name)),
    ...walkFiles(path.join(root, 'src/lib'), (_full, name) => TS_EXTENSIONS.test(name)),
    ...walkFiles(path.join(root, 'desktop/shared'), (_full, name) => TS_EXTENSIONS.test(name)),
    path.join(root, 'src/types.ts'),
  ].sort();

  assert.ok(files.length > 0, 'Expected TypeScript modules to audit');

  const violations = [];
  for (const filePath of files) {
    const scriptKind = filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    for (const { specifier, line } of collectRelativeSpecifiers(filePath, scriptKind)) {
      if (TS_EXTENSIONS.test(specifier)) {
        violations.push(`${toPosixRelative(root, filePath)}:${line} -> ${specifier}`);
      }
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found relative TypeScript import/export specifiers that break Vercel Node ESM emit:\n${violations.join('\n')}`,
  );
});

test('tsc-emitted api/ modules resolve every relative import and load cleanly under Node ESM', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'banana-api-emitted-'));
  try {
    try {
      execFileSync(
        process.execPath,
        [
          tscBin,
          '-p',
          path.join(root, 'api/tsconfig.json'),
          '--noEmit',
          'false',
          '--outDir',
          tmpDir,
          '--rootDir',
          root,
          '--declaration',
          'false',
          '--sourceMap',
          'false',
        ],
        { cwd: root, encoding: 'utf8', stdio: 'pipe' },
      );
    } catch (error) {
      const output = [error.stdout, error.stderr].filter(Boolean).join('\n').trim();
      assert.fail(`tsc emit for api/tsconfig.json failed:\n${output || error.message}`);
    }

    // Copy real non-TypeScript .js/.mjs helpers that api/tsconfig.json (allowJs: false) does not emit.
    for (const sourceRoot of [path.join(root, 'src'), path.join(root, 'api')]) {
      for (const filePath of walkFiles(sourceRoot, (_full, name) => /\.(?:js|mjs)$/.test(name))) {
        const dest = path.join(tmpDir, path.relative(root, filePath));
        if (fs.existsSync(dest)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(filePath, dest);
      }
    }

    const emittedFiles = walkFiles(tmpDir, (_full, name) => /\.(?:js|mjs)$/.test(name)).sort();
    const emittedFileSet = new Set(emittedFiles);
    assert.ok(emittedFiles.length > 0, 'Expected emitted JavaScript files');

    const unresolved = [];
    for (const emittedFile of emittedFiles) {
      for (const { specifier, line } of collectRelativeSpecifiers(emittedFile, ts.ScriptKind.JS)) {
        const target = path.resolve(path.dirname(emittedFile), specifier);
        if (TS_EXTENSIONS.test(specifier) || !emittedFileSet.has(target)) {
          unresolved.push(`${toPosixRelative(tmpDir, emittedFile)}:${line} -> ${specifier}`);
        }
      }
    }
    assert.deepEqual(
      unresolved,
      [],
      `Found unresolved relative imports in emitted JS:\n${unresolved.join('\n')}`,
    );

    fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.symlinkSync(
      path.join(root, 'node_modules'),
      path.join(tmpDir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    const sourceApiRoutes = fs.readdirSync(path.join(root, 'api'), { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts'))
      .map(entry => entry.name.replace(/\.ts$/, '.js'))
      .sort();
    assert.ok(sourceApiRoutes.length > 0, 'Expected API route modules under api/');

    for (const routeFile of sourceApiRoutes) {
      const emittedRoute = path.join(tmpDir, 'api', routeFile);
      assert.ok(fs.existsSync(emittedRoute), `Missing emitted API route: api/${routeFile}`);
      const mod = await import(pathToFileURL(emittedRoute).href);
      assert.equal(typeof mod.default, 'function', `Expected api/${routeFile} to export a default handler function`);
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
