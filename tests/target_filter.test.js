const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./register-ts');
const { buildTargetFilter, resolveTargetLocal } = load('data/actions/target.ts');

const hass = {
  entities: {
    'light.a': { entity_id: 'light.a', area_id: 'kitchen' },
    'light.b': { entity_id: 'light.b', area_id: 'kitchen' },
  },
  devices: {},
  areas: { kitchen: { area_id: 'kitchen' } },
};
const resolve = config => resolveTargetLocal(hass, { area_id: ['kitchen'] }, 'light', buildTargetFilter(config));

test('customize without include does not restrict an area target', () => {
  assert.equal(buildTargetFilter({ customize: { 'script.foo': { name: 'Foo' } } }), undefined);
  assert.deepEqual(resolve({ customize: { 'script.foo': { name: 'Foo' } } }), ['light.a', 'light.b']);
  assert.deepEqual(resolve({ customize: { 'light.a': { name: 'A' } } }), ['light.a', 'light.b']);
});

test('customize extends a configured include', () => {
  assert.deepEqual(resolve({ include: ['light.a'] }), ['light.a']);
  assert.deepEqual(resolve({ include: ['light.a'], customize: { 'light.b': {} } }), ['light.a', 'light.b']);
});

test('exclude still applies when only customize is set besides it', () => {
  const config = { exclude: ['light.b'], customize: { 'script.foo': {} } };
  assert.deepEqual(buildTargetFilter(config), { exclude: ['light.b'] });
  assert.deepEqual(resolve(config), ['light.a']);
});
