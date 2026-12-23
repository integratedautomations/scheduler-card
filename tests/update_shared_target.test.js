const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./register-ts');
const { updateSharedTarget } = load('data/schedule/update_shared_target.ts');

const slot = (...actions) => ({ actions: actions.map(([service, entity]) => ({ service, service_data: {}, target: entity ? { entity_id: [entity] } : {} })) });
const targets = slots => slots.map(s => s.actions.map(a => a.target.entity_id?.[0]));
const lamp = { entity_id: ['light.lamp'] };

test('an unrelated action in another slot keeps its target', () => {
  const slots = [slot(['climate.set_temperature', 'climate.hall']), slot(['light.turn_on'])];
  assert.deepEqual(targets(updateSharedTarget(slots, 1, 0, lamp)), [['climate.hall'], ['light.lamp']]);
});

test('a different target of the same domain is kept', () => {
  const slots = [slot(['light.turn_on', 'light.desk']), slot(['light.turn_off', 'light.sofa'])];
  assert.deepEqual(targets(updateSharedTarget(slots, 1, 0, lamp)), [['light.desk'], ['light.lamp']]);
});

test('slots sharing the target follow along', () => {
  const slots = [slot(['light.turn_on', 'light.desk']), slot(), slot(['light.turn_off', 'light.desk'])];
  assert.deepEqual(targets(updateSharedTarget(slots, 0, 0, lamp)), [['light.lamp'], [], ['light.lamp']]);
});

test('the input slots are not modified', () => {
  const slots = [slot(['light.turn_on', 'light.desk'])];
  updateSharedTarget(slots, 0, 0, lamp);
  assert.deepEqual(targets(slots), [['light.desk']]);
});
