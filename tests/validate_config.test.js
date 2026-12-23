const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./register-ts');
const { validateConfig } = load('data/validate_config.ts');

test('exclude_tags is accepted without tags', () => {
  assert.doesNotThrow(() => validateConfig({ exclude_tags: ['hidden'] }));
  assert.doesNotThrow(() => validateConfig({ exclude_tags: 'hidden' }));
});

test('an invalid exclude_tags is rejected, also when tags is valid', () => {
  assert.throws(() => validateConfig({ exclude_tags: 5, tags: ['a'] }), /exclude_tags/);
});
