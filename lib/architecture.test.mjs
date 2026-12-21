import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import ts from 'typescript';

const { dirname, join, normalize } = posix;

test('local modules have no import cycles or unreachable production files', () => {
  const files = ['instrumentation.ts', ...['app', 'components', 'lib'].flatMap(dir =>
    readdirSync(dir, { recursive: true }).map(name => name.replaceAll('\\', '/')).filter(name => /\.tsx?$/.test(name)).map(name => join(dir, name)))];
  const modules = new Set(files);
  const seen = new Set();
  const stack = [];
  function visit(file) {
    assert.ok(!stack.includes(file), 'Циклический импорт: ' + [...stack, file].join(' → '));
    if (seen.has(file)) return;
    seen.add(file);
    stack.push(file);
    const imports = ts.preProcessFile(readFileSync(file, 'utf8'), true, true).importedFiles;
    for (const {fileName} of imports) {
      if (fileName === '#finance-business') {
        ['lib/finance/business.example.ts', 'lib/finance/business.local.ts'].filter(path => modules.has(path)).forEach(visit);
        continue;
      }
      if (!fileName.startsWith('.') && !fileName.startsWith('@/')) continue;
      const base = fileName.startsWith('@/') ? normalize(fileName.slice(2)) : join(dirname(file), fileName);
      const target = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'].map(ext => base + ext).find(path => modules.has(path));
      if (target) visit(target);
    }
    stack.pop();
  }
  for (const file of files) {
    if (file === 'instrumentation.ts' || file.startsWith('app/') && /(^|\/)(page|layout|route|manifest|robots|sitemap|not-found|error|loading|template|default|global-error|icon|opengraph-image)\.tsx?$/.test(file)) visit(file);
  }
  assert.deepEqual(files.filter(file => !seen.has(file)), []);
});
