import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

export async function loadModule(path) {
  const source = readFileSync(path, 'utf8');
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

export async function check(sourceFile, namespace, makeCases, loadReference = loadModule) {
  if (!process.argv[2]) throw new Error('Provide the upstream JavaScript file path.');
  const reference = await loadReference(resolve(process.argv[2]));
  const cases = makeCases(reference);
  const dir = mkdtempSync(join(tmpdir(), 'blood-port-'));
  try {
    const source = readFileSync(sourceFile, 'utf8');
    const main = `
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
${cases.map(c => `    { ${c.code} }`).join('\n')}
}
`;
    writeFileSync(join(dir, 'main.blood'), source + main);
    writeFileSync(join(dir, 'package.blood'), `Package { name: "port-test", version: "0.1.0", entry: "${namespace}.main" }\n`);
    execFileSync('blood', ['build', '--release', '-o', 'test-port'], { cwd: dir, stdio: 'pipe' });
    const output = execFileSync(join(dir, 'test-port'), { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const lines = output.split('\n');
    assert.equal(lines.pop(), '');
    assert.equal(lines.length, cases.length);
    for (let i = 0; i < cases.length; i++) assert.equal(lines[i], cases[i].expected, `case ${i}: ${cases[i].code}`);
    console.log(`Prošlo ${cases.length} usporedbi s izvornim JavaScriptom.`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
export const literal = s => JSON.stringify(s);
export const print = expression => `let v = ${expression}; std.sys.Stdio.write_out("$v\\n")?`;
