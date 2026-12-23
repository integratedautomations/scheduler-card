import { HomeAssistant } from "../../lib/types";
import { Action, CardConfig, Target, TargetFilter, TargetKey, TargetSelection, TARGET_KEYS } from "../../types";
import { entityIncludedByConfig } from "./entity_included_by_config";
import { computeDomain, friendlyName } from "../../lib/entity";
import { localize } from "../../localize/localize";

const normalizeSelection = (selection?: TargetSelection | null): TargetSelection | undefined => {
  if (!selection) return undefined;
  let output: TargetSelection = {};
  TARGET_KEYS.forEach(key => {
    const value = [selection[key] || []].flat().filter(e => e);
    if (value.length) output = { ...output, [key]: [...new Set(value)].sort() };
  });
  return Object.keys(output).length ? output : undefined;
};

/** coerce every present target key to a sorted, de-duplicated string[] and
 * drop empty keys; returns undefined for an effectively empty target.
 * An `exclude` block (HA 2026.11) is normalized the same way and kept only
 * while there is something to exclude from, as HA and the backend do. */
export const normalizeTarget = (target?: Target | null): Target | undefined => {
  const output: Target | undefined = normalizeSelection(target);
  if (!output) return undefined;
  const exclude = normalizeSelection(target?.exclude);
  return exclude ? { ...output, exclude } : output;
};

export const isEmptyTarget = (target?: Target | null): boolean =>
  normalizeTarget(target) === undefined;

/** target contains device/area/floor/label references, or exclusions,
 * whose entity membership is resolved at execution time by the backend */
export const targetIsDynamic = (target?: Target | null): boolean => {
  const normalized = normalizeTarget(target);
  if (!normalized) return false;
  if (normalized.exclude) return true;
  return (<TargetKey[]>['device_id', 'area_id', 'floor_id', 'label_id'])
    .some(key => (normalized[key] || []).length);
};

/** target without its exclude block, e.g. for a backend that can't store one */
export const withoutExclude = (target?: Target | null): Target | undefined => {
  const normalized = normalizeTarget(target);
  if (!normalized || !normalized.exclude) return normalized;
  const { exclude: _exclude, ...rest } = normalized;
  return rest;
};

/** whether the scheduler backend understands target exclusions: asked once
 * per connection by previewing a target with an exclude block (backends
 * without support reject the block). Card and backend are updated
 * separately, so the editor only offers exclusions when they can be saved. */
const excludeSupport = new WeakMap<object, Promise<boolean>>();
export const backendSupportsExclude = (hass: HomeAssistant): Promise<boolean> => {
  const key = hass.connection as object;
  if (!excludeSupport.has(key)) {
    excludeSupport.set(key, hass
      .callWS({
        type: 'scheduler/resolve_target',
        target: { entity_id: ['sun.sun'], exclude: { entity_id: ['sun.sun'] } },
      })
      .then(() => true, () => false));
  }
  return excludeSupport.get(key)!;
};

export const targetEntities = (target?: Target | null): string[] =>
  [(normalizeTarget(target) || {}).entity_id || []].flat();

/** derive the include/exclude patterns to stamp into a schedule from the
 * saving card's configuration, matching entityIncludedByConfig: customize
 * keys extend a configured `include`, but don't restrict anything without
 * one, since everything is included then. Returns undefined when the config
 * imposes no restriction, so unrestricted schedules carry no filter */
export const buildTargetFilter = (config?: { include?: string[], exclude?: string[], customize?: Record<string, any> }): TargetFilter | undefined => {
  if (!config) return undefined;
  const include = config.include ? [...config.include, ...Object.keys(config.customize || {})] : [];
  const exclude = [...(config.exclude || [])];
  if (!include.length && !exclude.length) return undefined;
  let filter: TargetFilter = {};
  if (include.length) filter = { ...filter, include: [...new Set(include)] };
  if (exclude.length) filter = { ...filter, exclude: [...new Set(exclude)] };
  return filter;
};

const filterAsConfig = (filter?: TargetFilter | null) =>
  ({ include: filter?.include, exclude: filter?.exclude });

/** ask the backend to expand a target into concrete entity IDs, using the
 * same resolve_target() that schedule execution uses */
export const resolveTarget = (hass: HomeAssistant, target: Target, domain?: string, filter?: TargetFilter): Promise<string[]> =>
  hass
    .callWS<{ entities: string[] }>({
      type: 'scheduler/resolve_target',
      target: normalizeTarget(target) || {},
      ...(domain ? { domain: domain } : {}),
      ...(filter ? { target_filter: filter } : {}),
    })
    .then(res => res.entities);

/** client-side approximation of the backend resolution, for synchronous
 * display contexts (card filtering, row icons). Uses hass.entities /
 * hass.devices / hass.areas registry mirrors. */
export const resolveTargetLocal = (hass: HomeAssistant, target?: Target | null, domain?: string, filter?: TargetFilter | null): string[] => {
  const normalized = normalizeTarget(target);
  if (!normalized) return [];

  const resolved = expandSelectionLocal(hass, normalized, domain, filter);
  // like the backend (and HA): an exclusion takes out every entity of the
  // excluded item, explicit ones included, whatever the domain or filter
  if (normalized.exclude) {
    const excluded = expandSelectionLocal(hass, normalized.exclude);
    excluded.forEach(entityId => resolved.delete(entityId));
  }
  return [...resolved].sort();
};

const expandSelectionLocal = (hass: HomeAssistant, normalized: TargetSelection, domain?: string, filter?: TargetFilter | null): Set<string> => {
  const entities = (hass as any).entities || {};
  const devices = (hass as any).devices || {};
  const areas = (hass as any).areas || {};

  const explicit = [normalized.entity_id || []].flat();
  const deviceIds = new Set([normalized.device_id || []].flat());
  const areaIds = new Set([normalized.area_id || []].flat());
  const floorIds = new Set([normalized.floor_id || []].flat());
  const labelIds = new Set([normalized.label_id || []].flat());

  Object.values(areas).forEach((area: any) => {
    if (area.floor_id && floorIds.has(area.floor_id)) areaIds.add(area.area_id);
    if ((area.labels || []).some((l: string) => labelIds.has(l))) areaIds.add(area.area_id);
  });
  Object.values(devices).forEach((device: any) => {
    if ((device.labels || []).some((l: string) => labelIds.has(l))) deviceIds.add(device.id);
  });
  const areaDeviceIds = new Set(
    Object.values(devices)
      .filter((device: any) => device.area_id && areaIds.has(device.area_id))
      .map((device: any) => device.id)
  );

  const filterDomain = domain && domain != 'homeassistant' ? domain : undefined;
  const resolved = new Set(explicit);

  Object.values(entities).forEach((entry: any) => {
    if (entry.disabled_by || entry.hidden_by || entry.entity_category) return;
    let include = false;
    if (entry.device_id && deviceIds.has(entry.device_id)) include = true;
    else if (entry.area_id) include = areaIds.has(entry.area_id);
    else if (entry.device_id && areaDeviceIds.has(entry.device_id)) include = true;
    if (!include && (entry.labels || []).some((l: string) => labelIds.has(l))) include = true;
    if (!include) return;
    if (filterDomain && computeDomain(entry.entity_id) != filterDomain) return;
    if (filter && !entityIncludedByConfig(entry.entity_id, filterAsConfig(filter))) return;
    resolved.add(entry.entity_id);
  });

  return resolved;
};

/** entities to derive selector configuration and display from: explicit
 * entities for static targets; locally resolved entities (same-domain,
 * enabled, non-diagnostic) for dynamic targets */
export const actionTargetEntities = (hass: HomeAssistant, action: Action): string[] => {
  if (!targetIsDynamic(action.target)) return targetEntities(action.target);
  return resolveTargetLocal(hass, action.target, computeDomain(action.service), action.target_filter);
};

/** representative entity for selector configuration (e.g. min/max of a
 * temperature slider): first explicit entity, else first locally resolved */
export const representativeEntity = (hass: HomeAssistant, action: Action): string | undefined => {
  const explicit = targetEntities(action.target);
  if (explicit.length) return explicit[0];
  if (!targetIsDynamic(action.target)) return undefined;
  const domain = computeDomain(action.service);
  return resolveTargetLocal(hass, action.target, domain, action.target_filter).shift();
};

/** short human-readable description of a target's references, e.g.
 * "Kitchen, First floor, +2", or "Ground floor except Kitchen" for a target
 * with exclusions — uses registry names where available */
export const describeTarget = (hass: HomeAssistant, target?: Target | null, maxItems = 3): string => {
  const normalized = normalizeTarget(target);
  if (!normalized) return '';

  const names = describeSelection(hass, normalized, maxItems);
  if (!normalized.exclude) return names;
  return localize('ui.components.target.except', hass, ['{targets}', '{excluded}'],
    [names, describeSelection(hass, normalized.exclude, maxItems)]);
};

const describeSelection = (hass: HomeAssistant, normalized: TargetSelection, maxItems: number): string => {
  const areas = (hass as any).areas || {};
  const devices = (hass as any).devices || {};
  const floors = (hass as any).floors || {};
  const labels = (hass as any).labels || {};

  const names: string[] = [
    ...[normalized.floor_id || []].flat().map(e => floors[e]?.name || e),
    ...[normalized.area_id || []].flat().map(e => areas[e]?.name || e),
    ...[normalized.label_id || []].flat().map(e => labels[e]?.name || e),
    ...[normalized.device_id || []].flat().map(e => devices[e]?.name_by_user || devices[e]?.name || e),
    ...[normalized.entity_id || []].flat().map(e => hass.states[e] ? friendlyName(e, hass.states[e].attributes) : e),
  ];

  if (names.length <= maxItems) return names.join(', ');
  return [...names.slice(0, maxItems), `+${names.length - maxItems}`].join(', ');
};
