const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./register-ts');
const { suggestTarget } = load('data/schedule/suggest_target.ts');

const action = (service, ...entities) => ({ service, service_data: {}, target: entities.length ? { entity_id: entities } : {} });
const slot = (...actions) => ({ actions });
const lightOn = action('light.turn_on');
const suggest = (slots, idx, added = lightOn, replaceIdx) => suggestTarget(slots, idx, added, replaceIdx).target;
const entities = (...args) => suggest(...args).entity_id;

test('the nearest preceding slot wins, then the following ones', () => {
  const slots = [
    slot(action('light.turn_on', 'light.first')),
    slot(action('light.turn_on', 'light.near')),
    slot(),
    slot(action('light.turn_on', 'light.after')),
  ];
  assert.deepEqual(entities(slots, 2), ['light.near']);
  assert.deepEqual(entities(slots.slice(2), 0), ['light.after']);
});

test('empty slots are passed over', () => {
  const slots = [slot(action('light.turn_on', 'light.a')), slot(), slot(), slot(), slot(action('light.turn_on', 'light.b'))];
  assert.deepEqual(entities(slots, 2), ['light.a']);
  assert.deepEqual(entities(slots.slice(1), 0), ['light.b']);
});

test('a second action takes the second device of the neighbour, or none', () => {
  const neighbour = slot(action('light.turn_on', 'light.a'), action('light.turn_on', 'light.b'));
  const current = slot(action('light.turn_off', 'light.a'));
  assert.deepEqual(entities([neighbour, current], 1), ['light.b']);
  assert.deepEqual(suggest([slot(neighbour.actions[0]), current], 1), {});
  // the selected slot itself is no source
  assert.deepEqual(suggest([current], 0), {});
});

test('targets of another domain are not taken', () => {
  const slots = [slot(action('climate.set_temperature', 'climate.hall')), slot()];
  assert.deepEqual(suggest(slots, 1), {});
  slots.unshift(slot(action('light.turn_on', 'light.a')));
  assert.deepEqual(entities(slots, 2), ['light.a']);
});

test('area targets suit any domain, excluded entities not mattering', () => {
  const target = { area_id: ['kitchen'], exclude: { entity_id: ['switch.fridge'] } };
  const filter = { include: ['light.*'] };
  const slots = [slot({ service: 'switch.turn_off', service_data: {}, target, target_filter: filter }), slot()];
  const result = suggestTarget(slots, 1, lightOn);
  assert.deepEqual(result.target, target);
  assert.deepEqual(result.target_filter, filter);
});

test('the suggestion is a copy', () => {
  const slots = [slot({ service: 'light.turn_on', service_data: {}, target: { area_id: ['kitchen'] }, target_filter: { include: ['light.*'] } }), slot()];
  const result = suggestTarget(slots, 1, lightOn);
  assert.notEqual(result.target, slots[0].actions[0].target);
  assert.notEqual(result.target.area_id, slots[0].actions[0].target.area_id);
  assert.notEqual(result.target_filter, slots[0].actions[0].target_filter);
});

test('changing the type keeps the action its own target', () => {
  const slots = [slot(action('light.turn_on', 'light.other')), slot(action('light.turn_on', 'light.own'))];
  assert.deepEqual(entities(slots, 1, action('light.turn_off'), 0), ['light.own']);
  // an own target that doesn't suit is not swapped for another slot's
  const mixed = [slots[0], slot(action('switch.turn_on', 'switch.own'))];
  assert.deepEqual(suggest(mixed, 1, lightOn, 0), {});
  // without a target of its own it gets a suggestion
  assert.deepEqual(entities([slots[0], slot(action('light.turn_on'))], 1, action('light.turn_off'), 0), ['light.other']);
});

test('preconfigured targets and actions without a target are left alone', () => {
  const slots = [slot(action('light.turn_on', 'light.other')), slot()];
  const fixed = action('light.turn_on', 'light.fixed');
  assert.equal(suggestTarget(slots, 1, fixed), fixed);
  const script = { service: 'script.movie', service_data: {} };
  assert.equal(suggestTarget(slots, 1, script), script);
});

test('settings of the same device go together within a slot', () => {
  const mode = action('climate.set_hvac_mode', 'climate.hall');
  const temperature = action('climate.set_temperature');
  assert.deepEqual(entities([slot(mode)], 0, temperature), ['climate.hall']);
  // also when the neighbour has the same pair
  const pair = slot(mode, action('climate.set_temperature', 'climate.hall'));
  assert.deepEqual(entities([pair, slot(mode)], 1, temperature), ['climate.hall']);
  // the same setting twice is meant for another device
  assert.deepEqual(suggest([slot(pair.actions[1])], 0, temperature), {});
});
