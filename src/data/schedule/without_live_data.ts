import { Schedule } from "../../types";

/** a schedule without what the component changes by itself, so that the
 * editor doesn't take that for an edit */
export const withoutLiveData = (schedule: Schedule) => {
  const { timestamps, next_entries, skipped_trigger, skip_when_conditions_met, ...settings } = schedule;
  return settings;
};
