import { HomeAssistant } from "../../lib/types";
import { fireEvent } from "../../lib/fire_event";
import { localize } from "../../localize/localize";
import { hassLocalize } from "../../localize/hassLocalize";
import { GenericDialogParams } from "../../dialogs/generic-dialog";
import { Schedule } from "../../types";
import { formatDayTime } from "../format/format_day_time";
import { nextTrigger, pendingSkip, ScheduleAction } from "../schedule/menu_items";
import { fetchScheduleItem } from "./fetch_item";

/** the part of a scheduler.get result that running a schedule needs */
export interface ScheduleDetails {
  current_slot?: number | null;
  next_slot?: number | null;
  timeslots: { conditions_met?: boolean }[];
}

/** run now takes the active timeslot, or the next one if none is active */
export const pickTimeslot = (details: ScheduleDetails): number =>
  details.current_slot ?? details.next_slot ?? 0;

/** a dialog or toast event only arrives from an element in the document */
const connectedElement = (el: HTMLElement) =>
  el.isConnected ? el : document.querySelector('home-assistant') as HTMLElement;

export const notify = (el: HTMLElement, message: string) => {
  fireEvent(connectedElement(el), 'hass-notification', { message });
};

const callScheduler = (hass: HomeAssistant, service: string, service_data: object, return_response = false) =>
  hass.callWS<any>(<any>{
    type: 'call_service',
    domain: 'scheduler',
    service,
    service_data,
    ...(return_response ? { return_response } : {}),
  });

const confirmRunAnyway = (el: HTMLElement, hass: HomeAssistant) =>
  // the dialog also calls cancel while closing after confirm; a promise only
  // settles once
  new Promise<boolean>(resolve => {
    const params: GenericDialogParams = {
      title: localize('ui.panel.actions.conditions_title', hass),
      description: localize('ui.panel.actions.conditions_description', hass),
      primaryButtonLabel: localize('ui.panel.actions.run_anyway', hass),
      secondaryButtonLabel: hassLocalize('ui.common.cancel', hass),
      cancel: () => resolve(false),
      confirm: () => resolve(true),
    };
    fireEvent(connectedElement(el), 'show-dialog', {
      dialogTag: 'scheduler-generic-dialog',
      dialogImport: () => import('../../dialogs/generic-dialog'),
      dialogParams: params,
    });
  });

/** resolves to false when the user decides not to run after all */
export const runNow = async (el: HTMLElement, hass: HomeAssistant, entity_id: string): Promise<boolean> => {
  // conditions are checked up front: run_action on a schedule that tracks them
  // could still run later
  const result = await callScheduler(hass, 'get', { entity_id }, true);
  const details: ScheduleDetails = result.response.schedules[0];
  const timeslot = pickTimeslot(details);
  const data = { entity_id, timeslot };

  if (details.timeslots[timeslot]?.conditions_met === false) {
    if (!await confirmRunAnyway(el, hass)) return false;
    await callScheduler(hass, 'run_action', { ...data, skip_conditions: true });
  }
  else await callScheduler(hass, 'run_action', data);
  return true;
};

/** run, skip or undo a saved schedule, and say what happened */
export const performScheduleAction = async (
  el: HTMLElement,
  hass: HomeAssistant,
  schedule: Schedule,
  action: Exclude<ScheduleAction, 'copy'>
): Promise<void> => {
  const entity_id = schedule.entity_id!;
  try {
    if (action == 'run') {
      if (await runNow(el, hass, entity_id)) notify(el, localize('ui.panel.actions.ran', hass));
    }
    else if (action == 'skip') {
      const next = nextTrigger(schedule);
      await callScheduler(hass, 'skip_next', { entity_id });
      // the component decides what kind of skip it is
      const item = await fetchScheduleItem(hass, schedule.schedule_id!).catch(() => undefined);
      const skipped = (item && pendingSkip(item)) || next;
      if (item?.skip_when_conditions_met) notify(el, localize('ui.panel.actions.skipping_when_met', hass));
      else if (skipped) notify(el, localize('ui.panel.actions.skipping', hass, '{time}', formatDayTime(skipped, hass)));
    }
    else {
      await callScheduler(hass, 'cancel_skip', { entity_id });
      notify(el, localize('ui.panel.actions.skip_undone', hass));
    }
  } catch (err: any) {
    notify(el, err?.message || err?.body?.message || String(err));
  }
};
