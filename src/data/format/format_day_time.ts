import { HomeAssistant } from "../../lib/types";
import { useAmPm } from "../../lib/use_am_pm";
import { TimeMode } from "../../types";
import { timeToString } from "../time/time_to_string";
import { computeDayDisplay } from "./compute_days_display";

/** weekday and time of a timestamp: "Thu 12:00 pm" or "Thu 12:00" */
export const formatDayTime = (date: Date, hass: HomeAssistant) => {
  const time = timeToString(
    { mode: TimeMode.Fixed, hours: date.getHours(), minutes: date.getMinutes() },
    { seconds: false, am_pm: useAmPm(hass.locale) }
  );
  return `${computeDayDisplay(date, 'short', hass)} ${time}`;
};
