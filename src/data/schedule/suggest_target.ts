import { deepCompare } from "../../lib/deep_compare";
import { computeDomain } from "../../lib/entity";
import { Action, Timeslot } from "../../types";
import { isEmptyTarget, normalizeTarget, targetEntities } from "../actions/target";

/**
 * Prefill the target of an action that is being put in a slot: a new one, or
 * the one replacing the action at `replaceIdx`. Every slot has its own
 * targets, this only saves picking the same devices again.
 */
export const suggestTarget = (slots: Timeslot[], slotIdx: number, action: Action, replaceIdx?: number): Action => {
  // no target at all, or one that is preconfigured: leave it as it is
  if (!action.target || !isEmptyTarget(action.target)) return action;

  const domain = computeDomain(action.service);
  // explicit entities must be of the action's domain; areas, floors, labels and
  // devices always qualify, their resolution is filtered by domain at runtime
  const suits = (a: Action) => targetEntities(a.target).every(e => computeDomain(e) == domain);
  const adopt = (donor: Action): Action => JSON.parse(JSON.stringify(
    { ...action, target: donor.target, target_filter: donor.target_filter }
  ));

  const actions = slots[slotIdx].actions;
  const replaced = replaceIdx === undefined ? undefined : actions[replaceIdx];
  if (replaced && !isEmptyTarget(replaced.target)) return suits(replaced) ? adopt(replaced) : action;

  const used = actions
    .filter((a, i) => i !== replaceIdx && computeDomain(a.service) == domain)
    .map(a => normalizeTarget(a.target));

  // nearest first: back from the selected slot, then forward
  const others = [...slots.slice(0, slotIdx).reverse(), ...slots.slice(slotIdx + 1)];
  for (const slot of others) {
    const donor = slot.actions.find(a =>
      !isEmptyTarget(a.target)
      && suits(a)
      && !used.some(target => target && deepCompare(target, normalizeTarget(a.target)!))
    );
    if (donor) return adopt(donor);
  }

  // settings go together on one device, such as the mode and temperature of a
  // thermostat; on and off don't
  const isSetting = (a: Action) => a.service.includes('.set_');
  const companion = actions.find((a, i) =>
    i !== replaceIdx
    && computeDomain(a.service) == domain
    && a.service != action.service
    && (isSetting(a) || isSetting(action))
    && !isEmptyTarget(a.target)
    && suits(a)
  );
  return companion ? adopt(companion) : action;
};
