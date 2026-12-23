import { CSSResultGroup, LitElement, css, html } from "lit";
import { customElement, property } from "lit/decorators";
import { mdiDotsVertical } from "@mdi/js";
import { HomeAssistant } from "../lib/types";
import { Schedule } from "../types";
import { computeMenuItems, ScheduleAction } from "../data/schedule/menu_items";
import { formatDayTime } from "../data/format/format_day_time";
import { localize } from "../localize/localize";

const labels: Record<ScheduleAction, string> = {
  run: 'run_now',
  skip: 'skip_next',
  undo: 'undo_skip',
  copy: 'copy',
};

/**
 * Run now / Skip next / Copy. Fires 'scheduleAction', 'menu-opened' and
 * 'menu-closed'. Without `button` the trigger is an invisible anchor and the
 * menu is opened by calling open().
 */
@customElement("scheduler-actions-menu")
export class SchedulerActionsMenu extends LitElement {

  @property({ attribute: false }) hass!: HomeAssistant;
  @property({ attribute: false }) schedule!: Schedule;
  @property({ type: Boolean, reflect: true }) button = false;

  /** the only place that opens the dropdown from code */
  async open() {
    await customElements.whenDefined('ha-dropdown');
    await this.updateComplete;
    const dropdown = this.renderRoot.querySelector('ha-dropdown') as any;
    if (!dropdown) return;
    await dropdown.updateComplete;
    dropdown.open = true;
  }

  render() {
    const stateObj = this.hass.states[this.schedule.entity_id!];
    const items = computeMenuItems(this.schedule, stateObj?.state, this.hass.services.scheduler);

    return html`
      <ha-dropdown
        placement="${this.button ? 'bottom-end' : 'bottom-start'}"
        @wa-select=${this._select}
        @wa-show=${() => this._fire('menu-opened')}
        @wa-after-hide=${this._afterHide}
      >
        ${this.button
        ? html`<ha-icon-button
            slot="trigger"
            .label=${localize('ui.panel.actions.menu', this.hass)}
            .path=${mdiDotsVertical}
          ></ha-icon-button>`
        : html`<span slot="trigger" class="anchor"></span>`}
        ${items.map(item => html`
          <ha-dropdown-item value="${item.action}">
            <ha-icon slot="icon" icon="${item.icon}"></ha-icon>
            ${localize(`ui.panel.actions.${labels[item.action]}${item.whenMet ? '_when_met' : ''}`, this.hass, '{time}', item.time ? formatDayTime(item.time, this.hass) : '')}
          </ha-dropdown-item>
        `)}
      </ha-dropdown>
    `;
  }

  private _select(ev: CustomEvent) {
    ev.stopPropagation();
    const action = ev.detail.item.value as ScheduleAction;
    this._fire('scheduleAction', { action });
  }

  private _afterHide() {
    if (this.button) (this.renderRoot.querySelector('ha-icon-button') as HTMLElement | null)?.blur();
    this._fire('menu-closed');
  }

  private _fire(type: string, detail?: object) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  static get styles(): CSSResultGroup {
    return css`
      .anchor {
        display: block;
        width: 1px;
        height: 1px;
      }
    `;
  }
}
