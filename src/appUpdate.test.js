import test from 'node:test';
import assert from 'node:assert/strict';
import { findBundle } from './appUpdate.js';

test('finds the main script in a built page and in a full address', () => {
  assert.equal(findBundle('<script type="module" crossorigin src="/assets/index-6fWw_f-E.js"></script>'), '/assets/index-6fWw_f-E.js');
  assert.equal(findBundle('https://example.com/assets/index-abc.js'), '/assets/index-abc.js');
});

test('ignores pages without a built script', () => {
  assert.equal(findBundle('<script type="module" src="/src/main.jsx"></script>'), null);
  assert.equal(findBundle('<link href="/assets/index-abc.css">'), null);
});
