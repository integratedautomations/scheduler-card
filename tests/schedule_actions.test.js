const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./register-ts');
const { copyName, copySchedule, describeSchedule } = load('data/schedule/copy_schedule.ts');
const { computeMenuItems, pendingSkip } = load('data/schedule/menu_items.ts');
const { pickTimeslot, runNow, performScheduleAction } = load('data/store/schedule_actions.ts');
const { PressController, HOLD_DELAY } = load('lib/press_controller.ts');
const { localize } = load('localize/localize.ts');

const hass = {
  language: 'en',
  locale: { language: 'en', time_format: '24' },
  states: { 'light.desk': { attributes: { friendly_name: 'Desk' } } },
  services: {},
  localize: () => '',
};

const slot = (start, ...services) => ({
  start,
  actions: services.map(service => ({ service, service_data: {}, target: { entity_id: ['light.desk'] } })),
  conditions: { type: 'and', items: [{ entity_id: 'light.desk', match_type: 'is', value: 'off' }], track_changes: true },
});

const schedule = extra => ({
  schedule_id: 'abc',
  entity_id: 'switch.schedule_abc',
  name: 'Lamp',
  tags: ['night'],
  start_date: '2027-01-01',
  end_date: '2027-02-01',
  repeat_type: 'pause',
  enabled: false,
  skipped_trigger: '2027-01-02T12:00:00+00:00',
  skip: { date: '2027-01-02', start: '12:00:00' },
  timeslots: [{}],
  timestamps: ['2027-01-03T12:00:00+00:00'],
  next_entries: [0],
  entries: [{ weekdays: ['daily'], slots: [slot('12:00:00', 'light.turn_on')] }],
  ...extra,
});

test('a copy keeps the settings and drops identity, timing and skip data', () => {
  const original = schedule();
  const copy = copySchedule(original, 'unused');
  assert.deepEqual(Object.keys(copy).sort(),
    ['enabled', 'end_date', 'entries', 'name', 'next_entries', 'repeat_type', 'start_date', 'tags', 'timestamps']);
  assert.equal(copy.name, 'Lamp (copy)');
  assert.equal(copy.enabled, true);
  assert.deepEqual(copy.next_entries, []);
  assert.deepEqual(copy.timestamps, []);
  assert.deepEqual(copy.entries, original.entries);
  assert.notEqual(copy.entries[0].slots[0], original.entries[0].slots[0]);
  assert.deepEqual([copy.tags, copy.start_date, copy.end_date, copy.repeat_type], [['night'], '2027-01-01', '2027-02-01', 'pause']);
});

test('copies are numbered rather than stacking "(copy)"', () => {
  assert.equal(copyName('Lamp'), 'Lamp (copy)');
  assert.equal(copyName('Lamp (copy)'), 'Lamp (copy 2)');
  assert.equal(copyName('Lamp (copy 2)'), 'Lamp (copy 3)');
  assert.equal(copySchedule(schedule({ name: '' }), 'Desk: Turn on').name, 'Desk: Turn on (copy)');
});

test('an unnamed schedule is described by its stored timeslots, padding ignored', () => {
  const padded = schedule({
    name: undefined,
    entries: [{ weekdays: ['daily'], slots: [slot('00:00:00'), slot('12:00:00', 'light.turn_on'), slot('12:01:00')] }],
  });
  const description = describeSchedule(padded, hass);
  assert.match(description, /^Desk: /);
  assert.doesNotMatch(description, /</);
  assert.equal(description, describeSchedule(schedule({ name: '' }), hass));
});

test('run now picks the active timeslot, else the next one', () => {
  assert.equal(pickTimeslot({ current_slot: 2, next_slot: 3 }), 2);
  assert.equal(pickTimeslot({ current_slot: 0, next_slot: 1 }), 0);
  assert.equal(pickTimeslot({ current_slot: null, next_slot: 1 }), 1);
  assert.equal(pickTimeslot({ current_slot: null, next_slot: null }), 0);
});

const services = { get: {}, skip_next: {}, cancel_skip: {}, run_action: {} };
const now = new Date('2027-01-01T00:00:00+00:00');
const actions = (item, state, available = services) =>
  computeMenuItems(item, state, available, now).map(e => e.action);

test('the menu offers what the schedule and component allow', () => {
  const plain = schedule({ skipped_trigger: null });
  assert.deepEqual(actions(plain, 'on'), ['run', 'skip', 'copy']);
  assert.deepEqual(actions(schedule(), 'on'), ['run', 'undo', 'copy']);
  assert.deepEqual(actions(plain, 'off'), ['run', 'copy']);
  assert.deepEqual(actions(plain, 'completed'), ['run', 'copy']);
  assert.deepEqual(actions(schedule({ skipped_trigger: null, timestamps: [] }), 'on'), ['run', 'copy']);
  assert.deepEqual(actions(plain, 'on', { run_action: {} }), ['copy']);
  assert.deepEqual(actions(plain, 'on', undefined), ['run', 'skip', 'copy']);
  assert.deepEqual(computeMenuItems(plain, 'on', undefined, now).map(e => e.action), ['copy']);
});

test('a skip in the past counts as no skip', () => {
  const past = schedule({ skipped_trigger: '2026-01-01T00:00:00+00:00' });
  assert.equal(pendingSkip(past, now), undefined);
  assert.deepEqual(actions(past, 'on'), ['run', 'skip', 'copy']);
});

const fakeBackend = (details, onDialog) => {
  const calls = [];
  const events = [];
  return {
    calls,
    events,
    hass: {
      ...hass,
      callWS: async msg => {
        calls.push([msg.service, msg.service_data]);
        return msg.service == 'get' ? { response: { schedules: [details] } } : {};
      },
    },
    el: {
      isConnected: true,
      dispatchEvent: ev => {
        events.push(ev);
        if (ev.type == 'show-dialog') onDialog(ev.detail.dialogParams);
      },
    },
  };
};

const details = met => ({ current_slot: null, next_slot: 1, timeslots: [{ conditions_met: true }, { conditions_met: met }] });

test('met conditions run the timeslot without asking', async () => {
  const backend = fakeBackend(details(true), () => assert.fail('no dialog expected'));
  assert.equal(await runNow(backend.el, backend.hass, 'switch.a'), true);
  assert.deepEqual(backend.calls[1], ['run_action', { entity_id: 'switch.a', timeslot: 1 }]);
});

test('"Run anyway" runs once, although the closing dialog also cancels', async () => {
  const backend = fakeBackend(details(false), params => { params.confirm(); params.cancel(); });
  assert.equal(await runNow(backend.el, backend.hass, 'switch.a'), true);
  assert.deepEqual(backend.calls.map(e => e[0]), ['get', 'run_action']);
  assert.deepEqual(backend.calls[1][1], { entity_id: 'switch.a', timeslot: 1, skip_conditions: true });
});

test('cancel does not call run_action', async () => {
  const backend = fakeBackend(details(false), params => params.cancel());
  assert.equal(await runNow(backend.el, backend.hass, 'switch.a'), false);
  assert.deepEqual(backend.calls.map(e => e[0]), ['get']);
});

test('a backend error ends up in a toast', async () => {
  const backend = fakeBackend(details(true));
  backend.hass.callWS = async () => { throw { code: 'x', message: 'nothing to skip' }; };
  await performScheduleAction(backend.el, backend.hass, schedule(), 'skip');
  assert.deepEqual(backend.events.map(e => [e.type, e.detail.message]), [['hass-notification', 'nothing to skip']]);
});

test('other languages fall back to the English text', () => {
  for (const language of ['de', 'ja']) {
    assert.equal(localize('ui.panel.actions.run_now', { locale: { language } }), 'Run now');
    assert.equal(localize('ui.panel.common.copy_suffix', { locale: { language } }), 'copy');
  }
});

const press = t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const state = { opened: 0 };
  state.press = new PressController(() => state.opened++);
  return state;
};

test('a tap is a click and opens no menu', t => {
  const s = press(t);
  s.press.down(0, 0);
  t.mock.timers.tick(HOLD_DELAY - 1);
  s.press.release();
  t.mock.timers.tick(HOLD_DELAY);
  assert.equal(s.press.click(), true);
  assert.equal(s.opened, 0);
});

test('a hold opens the menu and swallows only its own click', t => {
  const s = press(t);
  s.press.down(0, 0);
  s.press.move(6, 6);
  t.mock.timers.tick(HOLD_DELAY);
  s.press.release();
  assert.equal(s.opened, 1);
  assert.equal(s.press.click(), false);
  assert.equal(s.press.click(), true);
});

test('a hold without a following click does not eat the next tap', t => {
  const s = press(t);
  s.press.down(0, 0);
  t.mock.timers.tick(HOLD_DELAY);
  s.press.closed();
  s.press.down(0, 0);
  s.press.release();
  assert.equal(s.press.click(), true);
});

test('moving more than 10 px is a scroll, not a hold', t => {
  const s = press(t);
  s.press.down(0, 0);
  s.press.move(0, 11);
  t.mock.timers.tick(HOLD_DELAY);
  assert.equal(s.opened, 0);
});

test('a long press that also fires contextmenu opens once, in either order', t => {
  const s = press(t);
  s.press.down(0, 0);
  t.mock.timers.tick(HOLD_DELAY);
  s.press.contextMenu();
  assert.equal(s.opened, 1);

  s.press.closed();
  s.press.down(0, 0);
  s.press.contextMenu();
  t.mock.timers.tick(HOLD_DELAY);
  assert.equal(s.opened, 2);
  assert.equal(s.press.click(), false);
});

test('right-click opens the menu without starting a hold', t => {
  const s = press(t);
  s.press.down(0, 0, 2);
  s.press.contextMenu();
  t.mock.timers.tick(HOLD_DELAY);
  assert.equal(s.opened, 1);
  assert.equal(s.press.click(), true);
});

test('reset drops a pending hold', t => {
  const s = press(t);
  s.press.down(0, 0);
  s.press.reset();
  t.mock.timers.tick(HOLD_DELAY);
  assert.equal(s.opened, 0);
});

const { withoutLiveData } = load('data/schedule/without_live_data.ts');
const { exportSchedule } = load('data/store/save_schedule.ts');

// next trigger still ahead, nothing skipped by date
const current = extra => schedule({ skipped_trigger: null, skip_when_conditions_met: false, ...extra });
const unconditional = [{ weekdays: ['daily'], slots: [{ ...slot('12:00:00', 'light.turn_on'), conditions: { type: 'or', items: [] } }] }];
const skipItem = item => computeMenuItems(item, 'on', services, now).find(e => e.action == 'skip' || e.action == 'undo');

test('an older component keeps the dated skip, conditions or not', () => {
  const item = skipItem(schedule({ skipped_trigger: null }));
  assert.equal(item.action, 'skip');
  assert.equal(item.whenMet, undefined);
  assert.ok(item.time);
});

test('the next timeslot having conditions makes it a conditional skip', () => {
  assert.equal(skipItem(current()).whenMet, true);
  assert.equal(skipItem(current({ entries: unconditional })).whenMet, undefined);
});

test('conditions are read off the next stored timeslot, past the editor padding', () => {
  const [plain] = unconditional[0].slots;
  const slots = [slot('00:00:00'), plain, slot('13:00:00', 'light.turn_off'), slot('14:00:00')];
  const entries = [{ weekdays: ['daily'], slots }];
  assert.equal(skipItem(current({ entries })).whenMet, undefined);
  assert.equal(skipItem(current({ entries, next_entries: [1], timestamps: ['', '2027-01-03T13:00:00+00:00'] })).whenMet, true);
});

test('a waiting skip can be undone, also without a next trigger', () => {
  for (const timestamps of [['2027-01-03T12:00:00+00:00'], []]) {
    const item = skipItem(current({ skip_when_conditions_met: true, timestamps }));
    assert.deepEqual([item.action, item.whenMet, item.time], ['undo', true, undefined]);
  }
});

test('the toast after a skip follows what the component did', async () => {
  for (const [item, expected] of [
    [{ skip_when_conditions_met: true }, /^Skipping the next time conditions are met$/],
    [{ skip_when_conditions_met: false }, /^Skipping \S+ \d\d:\d\d$/],
  ]) {
    const backend = fakeBackend(details(true));
    backend.hass.callWS = async msg => msg.type == 'scheduler/item'
      ? { ...item, weekdays: ['daily'], timeslots: [], next_entries: [], timestamps: [] }
      : {};
    await performScheduleAction(backend.el, backend.hass, schedule({ timestamps: ['2999-01-01T12:00:00'] }), 'skip');
    assert.match(backend.events[0].detail.message, expected);
  }
});

test('the skip state is neither saved, copied nor an edit', () => {
  const item = current({ skip_when_conditions_met: true });
  for (const output of [exportSchedule(item), copySchedule(item, '')])
    assert.equal('skip_when_conditions_met' in output, false);
  assert.deepEqual(withoutLiveData(item), withoutLiveData(schedule({ timestamps: [], next_entries: [] })));
});
