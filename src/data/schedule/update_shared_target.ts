import { deepCompare } from "../../lib/deep_compare";
import { computeDomain } from "../../lib/entity";
import { Action, Target, TargetFilter, Timeslot } from "../../types";
import { normalizeTarget } from "../actions/target";

/**
 * Set the target of the action at `actionIdx` in the selected slot.
 *
 * The slots of a time scheme usually control the same thing (e.g. on in one
 * slot, off in the next), so the action at the same position in the other
 * slots follows along, but only while it shares the target being replaced and
 * acts on the same domain. Slots with an unrelated action are left alone.
 */
export const updateSharedTarget = (
  slots: Timeslot[],
  slotIdx: number,
  actionIdx: number,
  target?: Target,
  targetFilter?: TargetFilter
): Timeslot[] => {
  const edited = slots[slotIdx].actions[actionIdx];
  const isShared = (action: Action) =>
    computeDomain(action.service) == computeDomain(edited.service)
    && deepCompare(normalizeTarget(action.target) || {}, normalizeTarget(edited.target) || {});

  return slots.map((slot, i) => {
    const current = slot.actions[actionIdx];
    if (!current || (i != slotIdx && !isShared(current))) return slot;
    const actions = [...slot.actions];
    actions[actionIdx] = { ...current, target: target || {}, target_filter: targetFilter };
    return { ...slot, actions };
  });
};
