import { HomeAssistant } from "../../lib/types";
import { CustomConfig, DisplayItem, Schedule } from "../../types";
import { computeScheduleDisplay } from "../format/compute_schedule_display";

/** "Lamp" -> "Lamp (copy)" -> "Lamp (copy 2)" */
export const copyName = (name: string, suffix = 'copy'): string => {
  const escaped = suffix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = name.match(new RegExp(`^(.*?)\\s*\\(${escaped}(?: (\\d+))?\\)$`));
  return match
    ? `${match[1]} (${suffix} ${(Number(match[2]) || 1) + 1})`.trim()
    : `${name} (${suffix})`.trim();
};

/** what the row of an unnamed schedule shows by default, as plain text */
export const describeSchedule = (schedule: Schedule, hass: HomeAssistant, customize?: CustomConfig): string => {
  try {
    // the editor pads schedules with empty timeslots, which aren't stored and
    // which next_entries doesn't count
    const entries = schedule.entries.map(e => ({ ...e, slots: e.slots.filter(s => s.actions.length) }));
    const next = schedule.next_entries[0] || 0;
    const stored: Schedule = { ...schedule, name: '', entries, next_entries: entries[0].slots[next] ? [next] : [] };
    return computeScheduleDisplay(stored, DisplayItem.Default, hass, customize)
      .join(' ')
      .replace(/<[^>]*>/g, '')
      .trim();
  } catch (e) {
    return '';
  }
};

/** a new, unsaved schedule with the settings of an existing one */
export const copySchedule = (schedule: Schedule, description: string, suffix = 'copy'): Schedule => {
  // only settings: IDs, timing and skip data stay with the original
  const { entries, tags, start_date, end_date, repeat_type, name } = schedule;
  return {
    ...JSON.parse(JSON.stringify({ entries, tags, start_date, end_date, repeat_type })),
    name: copyName(name?.trim() || description, suffix),
    enabled: true,
    next_entries: [],
    timestamps: [],
  };
};
