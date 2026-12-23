import { Schedule } from "../../types";

export type ScheduleAction = 'run' | 'skip' | 'undo' | 'copy';

export interface ScheduleMenuItem {
  action: ScheduleAction;
  icon: string;
  /** the trigger that gets skipped, or restored */
  time?: Date;
  /** the skip waits for conditions, so no time can be named */
  whenMet?: boolean;
}

const futureDate = (value: string | null | undefined, now: Date): Date | undefined => {
  if (!value) return undefined;
  const date = new Date(value);
  return date.valueOf() > now.valueOf() ? date : undefined;
};

/** the skipped trigger, as long as it is still to come */
export const pendingSkip = (schedule: Schedule, now = new Date()) =>
  futureDate(schedule.skipped_trigger, now);

export const nextTrigger = (schedule: Schedule, now = new Date()) =>
  futureDate(schedule.timestamps?.[schedule.next_entries?.[0] || 0], now);

/** whether skip_next would wait for the conditions of the next timeslot */
export const skipsWhenMet = (schedule: Schedule) => {
  // only a component that can do so sends the field
  if (schedule.skip_when_conditions_met === undefined) return false;
  // next_entries counts the stored timeslots, not the empty ones the editor adds
  const slot = schedule.entries[0].slots.filter(e => e.actions.length)[schedule.next_entries?.[0] || 0];
  return Boolean(slot?.conditions?.items.length);
};

/**
 * The entries of a schedule's menu. `services` are those of the scheduler
 * domain: an older component lacks some of them.
 */
export const computeMenuItems = (
  schedule: Schedule,
  state: string | undefined,
  services: object | undefined,
  now = new Date()
): ScheduleMenuItem[] => {
  const available = services || {};
  const active = state !== undefined && !['off', 'completed', 'unavailable'].includes(state);
  const items: ScheduleMenuItem[] = [];

  // 'get' arrived together with the timeslot option of run_action
  if ('get' in available && schedule.entity_id) items.push({ action: 'run', icon: 'mdi:play' });

  if ('skip_next' in available && active) {
    const skipped = pendingSkip(schedule, now);
    const next = nextTrigger(schedule, now);
    if (schedule.skip_when_conditions_met) items.push({ action: 'undo', icon: 'mdi:undo', whenMet: true });
    else if (skipped) items.push({ action: 'undo', icon: 'mdi:undo', time: skipped });
    else if (next) items.push({ action: 'skip', icon: 'mdi:skip-next', time: next, ...(skipsWhenMet(schedule) ? { whenMet: true } : {}) });
  }

  items.push({ action: 'copy', icon: 'mdi:content-copy' });
  return items;
};
