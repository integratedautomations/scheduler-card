import { CSSResultGroup, LitElement, PropertyValues, css, html } from "lit";
import { customElement, property, state } from "lit/decorators";
import { CardConfig, Schedule } from "../types";
import { computeActionIcon } from "../data/format/compute_action_icon";
import { HomeAssistant } from "../lib/types";
import { computeScheduleDisplay } from "../data/format/compute_schedule_display";
import { unsafeHTML } from 'lit/directives/unsafe-html';
import { computeEntityIcon } from "../data/format/compute_entity_icon";
import { computeDomain } from "../lib/entity";

import { ifDefined } from 'lit/directives/if-defined';

import './scheduler-relative-time';
import { DEFAULT_PRIMARY_INFO_DISPLAY, DEFAULT_SECONDARY_INFO_DISPLAY } from "../const";
import { actionTargetEntities, targetEntities } from "../data/actions/target";
import { EntityScheduleMatch } from "../data/store/subscribe_entity_schedules";
import { formatEntityMatch } from "../data/format/format_entity_match";
import { computeScheduleEntities } from "../data/schedule/compute_schedule_entities";
import { localize } from "../localize/localize";
import { PressController } from "../lib/press_controller";
import { pendingSkip } from "../data/schedule/menu_items";
import { performScheduleAction } from "../data/store/schedule_actions";
import { formatDayTime } from "../data/format/format_day_time";
import type { SchedulerActionsMenu } from "./scheduler-actions-menu";
import './scheduler-actions-menu';

@customElement("scheduler-item-row")
export class SchedulerItemRow extends LitElement {

  @property() hass!: HomeAssistant;
  @property() schedule_id!: string;
  @property() schedule!: Schedule;
  @property() config!: CardConfig;
  /** entity mode only: why this schedule matched the card's entity */
  @property({ attribute: false }) matchedVia?: EntityScheduleMatch;

  @state() private _menuOpen = false;

  private _affectedCache?: { schedule: Schedule, registries: any[], count: number };

  private _press = new PressController(() => { this._menuOpen = true; });
  private _menuFromKeyboard = false;

  constructor() {
    super();
    this.addEventListener('pointerdown', (ev: PointerEvent) => {
      if (this._ignoresPress(ev)) return;
      this._menuFromKeyboard = false;
      if (ev.isPrimary) this._press.down(ev.clientX, ev.clientY, ev.button);
      else this._press.release();
    });
    this.addEventListener('pointermove', (ev: PointerEvent) => this._press.move(ev.clientX, ev.clientY));
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(type =>
      this.addEventListener(type, () => this._press.release()));
    this.addEventListener('contextmenu', (ev: Event) => {
      if (this._ignoresPress(ev)) return;
      ev.preventDefault();
      this._press.contextMenu();
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._closeMenu();
  }

  protected updated(changedProps: PropertyValues) {
    // the list reuses rows by position: a menu must not move to another schedule
    if (changedProps.get('schedule_id') !== undefined) this._closeMenu();
    else if (changedProps.has('_menuOpen') && this._menuOpen)
      (this.renderRoot.querySelector('scheduler-actions-menu') as SchedulerActionsMenu | null)?.open();
  }

  render() {
    try {
      const stateObj = this.hass.states[this.schedule.entity_id!];
      if (!stateObj) return html``;
      const disabled = ['off', 'completed'].includes(stateObj.state);
      const entityMode = Boolean(this.config.entity_id);
      const affected = entityMode ? this._affectedEntityCount() : 0;
      const toggleLabel = entityMode && affected
        ? localize(`ui.panel.overview.entity_mode.${affected == 1 ? 'toggle_label_single' : 'toggle_label'}`, this.hass, '{number}', String(affected))
        : undefined;
      const nextAction = this.schedule.entries[0].slots[this.schedule.next_entries[0] || 0].actions[0];

      let icon = computeActionIcon(nextAction, this.config.customize);
      if (this.config.display_options?.icon == 'entity') {
        let entityId = actionTargetEntities(this.hass, nextAction).shift();
        if (['script', 'notify'].includes(computeDomain(nextAction.service))) entityId = nextAction.service;
        if (entityId) icon = computeEntityIcon(entityId, this.config.customize, this.hass);
      }
      // dynamic targets resolve at execution time; an empty resolution is
      // legitimate (e.g. area currently has no matching entities), so the
      // 'defective' marker only applies to explicitly selected entities
      const hasRemovedEntity = !targetEntities(nextAction.target).every(entity_id => Object.keys(this.hass.states).includes(entity_id));
      if (hasRemovedEntity) icon = 'mdi:help';

      const skipped = pendingSkip(this.schedule);
      const skipText = this.schedule.skip_when_conditions_met
        ? localize('ui.panel.actions.skipping_when_met', this.hass)
        : skipped
          ? localize('ui.panel.actions.skipping', this.hass, '{time}', formatDayTime(skipped, this.hass))
          : '';

      return html`
      <ha-icon
        icon="${icon}"
        @click=${this._handleIconClick}
        class="${disabled ? 'disabled' : ''}"
      ></ha-icon>

      <div
        class="info ${disabled ? 'disabled' : ''} ${hasRemovedEntity ? 'defective' : ''}"
        @click=${this._handleItemClick}
        @keydown=${this._handleKeyDown}
        tabindex="0"
        role="button"
      >
        ${this.renderDisplayItem(this.config.display_options?.primary_info || DEFAULT_PRIMARY_INFO_DISPLAY)}
        <div class="secondary">
        ${this.renderDisplayItem(this.config.display_options?.secondary_info || DEFAULT_SECONDARY_INFO_DISPLAY)}
        </div>
        ${skipText
          ? html`<div class="skip-pending">
              <ha-icon icon="mdi:skip-next"></ha-icon>
              <span>${skipText}</span>
            </div>`
          : ''}
        ${entityMode ? this.renderEntityMatch(affected) : ''}
      </div>
      <div class="state">
        ${this.config.show_toggle_switches !== false
          ? html`<ha-switch
              ?checked=${['on', 'triggered'].includes(stateObj.state || '')}
              ?disabled=${stateObj.state == 'completed'}
              @change=${this._toggleEnableDisable}
              aria-label=${ifDefined(toggleLabel)}
              title=${ifDefined(toggleLabel)}
            ></ha-switch>`
          : ''}
      </div>
      ${this._menuOpen
          ? html`<scheduler-actions-menu
              .hass=${this.hass}
              .schedule=${this.schedule}
              @scheduleAction=${this._handleScheduleAction}
              @menu-closed=${this._handleMenuClosed}
            ></scheduler-actions-menu>`
          : ''}
    `;
    } catch (e) {
      return html`
        <hui-warning .hass=${this.hass} @click=${this._handleItemClick}>
          <span style="white-space: normal">
            Failed to display schedule ${this.schedule.entity_id}.
            Reason: ${e}
          </span>
        </hui-warning>
      `;
    }
  }

  private renderDisplayItem(displayItem: string | string[]) {
    const replacePreservedTags = (input: string) => {
      const parts = input.split('<relative-time></relative-time>');
      if (parts.length > 1) {
        const ts = this.schedule.timestamps![this.schedule.next_entries[0] || 0];
        return html`
          ${parts[0] ? unsafeHTML(parts[0]) : ''}
          <scheduler-relative-time
            .hass=${this.hass}
            .datetime=${new Date(ts)}
          >
          </scheduler-relative-time>
          ${parts[1] ? unsafeHTML(parts[1]) : ''}
        `;
      }
      const res = input.match(/^(<tag>[^<]*<\/tag>)+$/);
      if (res !== null) {
        let tags = input.split(/<tag>([^<]*)<\/tag>/).filter(e => e);
        return html`
          <div class="tags">
            ${tags?.map(e => html`<span class="tag">${e}</span>`)}
          </div>`;
      }
      return unsafeHTML(input);
    };

    // the slot and condition lists are block elements that already end their
    // own line; a <br/> after them would add an empty line below
    const isBlock = (input: string) =>
      input.startsWith('<div class="slots-list">') || input.startsWith('<div class="conditions-list">');

    return computeScheduleDisplay(this.schedule, displayItem, this.hass, this.config.customize)
      .filter(e => e.length)
      .map(e =>
        isBlock(e) ? html`${replacePreservedTags(e)}` : html`${replacePreservedTags(e)}<br/>`
      );
  }

  private renderEntityMatch(affected: number) {
    const matchLabel = formatEntityMatch(this.matchedVia, this.hass);
    if (!matchLabel && !affected) return '';
    return html`
      <div class="entity-match">
        ${matchLabel ? html`<span class="match-chip">${matchLabel}</span>` : ''}
        ${affected
        ? html`<span class="affects">${localize(`ui.panel.overview.entity_mode.${affected == 1 ? 'affects_entities_single' : 'affects_entities'}`, this.hass, '{number}', String(affected))}</span>`
        : ''}
      </div>
    `;
  }

  // resolving dynamic targets walks the entity registry, and rows re-render
  // on every hass update, so reuse the count until the schedule or a
  // registry actually changes
  private _affectedEntityCount(): number {
    const h = this.hass as any;
    const registries = [h.entities, h.devices, h.areas, h.floors];
    const cache = this._affectedCache;
    if (cache && cache.schedule === this.schedule && cache.registries.every((r, i) => r === registries[i]))
      return cache.count;
    const count = computeScheduleEntities(this.schedule, this.hass).length;
    this._affectedCache = { schedule: this.schedule, registries, count };
    return count;
  }

  private _handleItemClick(_ev: Event) {
    if (!this._press.click()) return;
    const myEvent = new CustomEvent('editClick', { detail: { schedule_id: this.schedule_id } });
    this.dispatchEvent(myEvent);
  }

  private _handleIconClick(_ev: Event) {
    if (!this._press.click()) return;
    const myEvent = new CustomEvent('editClick', { detail: { schedule_id: this.schedule_id } });
    this.dispatchEvent(myEvent);
  }

  /** the switch and the menu itself keep their own behaviour */
  private _ignoresPress(ev: Event) {
    return ev.composedPath().some(el => el instanceof Element
      && (el.classList.contains('state') || el.localName == 'scheduler-actions-menu'));
  }

  private _handleKeyDown(ev: KeyboardEvent) {
    // an open menu handles the keyboard itself
    if (this._press.menuOpen) return;
    if (ev.key == 'Enter') {
      ev.preventDefault();
      this.dispatchEvent(new CustomEvent('editClick', { detail: { schedule_id: this.schedule_id } }));
    }
    else if (ev.key == 'ContextMenu' || (ev.key == 'F10' && ev.shiftKey)) {
      ev.preventDefault();
      this._menuFromKeyboard = true;
      this._press.open();
    }
  }

  private _handleScheduleAction(ev: CustomEvent) {
    const action = ev.detail.action;
    if (action == 'copy') this.dispatchEvent(new CustomEvent('copyClick'));
    else performScheduleAction(this, this.hass, this.schedule, action);
  }

  private _handleMenuClosed() {
    this._closeMenu();
    if (this._menuFromKeyboard) (this.renderRoot.querySelector('.info') as HTMLElement | null)?.focus();
  }

  private _closeMenu() {
    this._press.reset();
    this._menuOpen = false;
  }

  private _toggleEnableDisable(ev: Event) {
    const checked = (ev.target as HTMLInputElement).checked;
    this.hass.callService('switch', checked ? 'turn_on' : 'turn_off', { entity_id: this.schedule.entity_id });
  }


  static get styles(): CSSResultGroup {
    return css`
      :host {
        display: flex;
        align-items: center;
        flex-direction: row;
        position: relative;
        /* holding a row opens its menu, not the text selection of the browser */
        user-select: none;
        -webkit-user-select: none;
        -webkit-touch-callout: none;
      }
      scheduler-actions-menu {
        position: absolute;
        inset-inline-start: 56px;
        bottom: 0;
      }
      div.skip-pending {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 0.875rem;
        color: var(--secondary-text-color);
        /* unlike the other lines, wraps in a narrow row */
        white-space: normal;
      }
      .skip-pending ha-icon {
        flex: none;
        --mdc-icon-size: 16px;
        color: inherit;
      }
      .info {
        margin-left: 16px;
        margin-right: 8px;
        margin-inline-start: 16px;
        margin-inline-end: 8px;
        flex: 1 1 30%;
        transition: color 0.2s ease-in-out;
        cursor: pointer;
        line-height: var(--ha-line-height-normal);
      }
      .info,
      .info > * {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .flex ::slotted(*) {
        margin-left: 8px;
        margin-inline-start: 8px;
        margin-inline-end: initial;
        min-width: 0;
      }
      .flex ::slotted([slot="secondary"]) {
        margin-left: 0;
        margin-inline-start: 0;
        margin-inline-end: initial;
      }
      .secondary,
      ha-relative-time {
        color: var(--secondary-text-color);
        transition: color 0.2s ease-in-out;
      }
      .state {
        text-align: var(--float-end);
      }
      .value {
        direction: ltr;
      }
      ha-icon {
        display: flex;
        flex: 0 0 40px;
        color: var(--state-icon-color);
        transition: color 0.2s ease-in-out;
        cursor: pointer;
        align-items: center;
        justify-content: center;
      }
      ha-icon.disabled {
        color: var(--disabled-text-color);
      }
      div.disabled {
        --primary-text-color: var(--disabled-text-color);
        --secondary-text-color: var(--disabled-text-color);
        --state-icon-color: var(--disabled-text-color);
        color: var(--disabled-text-color);
      }
      div.tags {
        display: flex;
        gap: 5px;
        flex-wrap: wrap;
      }
      .secondary .conditions-list {
        display: grid;
        grid-template-columns: minmax(1.5em, auto) 1fr;
        column-gap: 6px;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
      }
      .condition-row {
        /* not a grid itself: 'contents' hands its two children straight to
           the parent's grid, so the divider column is sized once across all
           rows instead of independently (and misaligned) per row */
        display: contents;
      }
      .condition-prefix {
        text-align: right;
        text-transform: uppercase;
        border-right: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
        padding-right: 6px;
      }
      .condition-text {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .secondary .slots-list {
        display: grid;
        grid-template-columns: auto 1fr;
        column-gap: 6px;
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
      }
      .slot-row {
        /* same shared-grid trick as .condition-row, so times line up */
        display: contents;
      }
      .slot-time {
        white-space: nowrap;
        border-right: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
        padding-right: 6px;
      }
      .slot-action {
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .slot-row.next > span {
        color: var(--primary-text-color);
        font-weight: 500;
      }
      span.tag {
        height: 28px;
        border-radius: 14px;
        background: rgba(var(--rgb-primary-color), 0.40);
        color: var(--primary-text-color);
        line-height: 1.25rem;
        font-size: 0.875rem;
        padding: 0px 12px;
        display: flex;
        align-items: center;
        box-sizing: border-box;
      }
      .defective {
        text-decoration: line-through;
      }
      div.entity-match {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-top: 4px;
      }
      span.match-chip {
        flex: none;
        height: 20px;
        line-height: 20px;
        padding: 0 8px;
        border-radius: 10px;
        font-size: 0.75rem;
        background: rgba(var(--rgb-primary-color), 0.15);
        color: var(--primary-color);
      }
      span.affects {
        overflow: hidden;
        text-overflow: ellipsis;
        font-size: 0.75rem;
        color: var(--secondary-text-color);
      }
    `;
  }
}