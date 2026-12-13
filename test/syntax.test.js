import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

// The app's own modules need a browser to run, but they must at least parse.
test('every module parses', () => {
  for (const dir of ['js', 'worker/src', 'bench']) {
    for (const f of readdirSync(new URL(`../${dir}/`, import.meta.url)).filter((x) => x.endsWith('.js'))) {
      assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', `${dir}/${f}`], { stdio: 'pipe' }), `${dir}/${f}`);
    }
  }
});
