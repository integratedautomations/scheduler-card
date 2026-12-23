export const HOLD_DELAY = 500;
export const MOVE_TOLERANCE = 10;

/**
 * Tells a tap from a hold, a scroll and a right-click, without depending on
 * the DOM. The caller feeds it the pointer events of one element and asks
 * click() whether a click is a genuine tap.
 */
export class PressController {
  /** set while the menu is shown, so one press can't open it twice */
  menuOpen = false;

  private _timer?: ReturnType<typeof setTimeout>;
  private _x = 0;
  private _y = 0;
  private _swallowClick = false;

  constructor(private _onOpen: () => void) { }

  down(x: number, y: number, button = 0) {
    this.release();
    // a new press: whatever happened to the last one, its click is history
    this._swallowClick = false;
    if (button !== 0) return;
    this._x = x;
    this._y = y;
    this._timer = setTimeout(() => {
      this._timer = undefined;
      this._swallowClick = true;
      this.open();
    }, HOLD_DELAY);
  }

  move(x: number, y: number) {
    if (this._timer !== undefined && Math.hypot(x - this._x, y - this._y) > MOVE_TOLERANCE) this.release();
  }

  /** pointer lifted, cancelled or gone: a pending hold is off */
  release() {
    if (this._timer === undefined) return;
    clearTimeout(this._timer);
    this._timer = undefined;
  }

  /** right-click, or the long press of Android (which also fires this) */
  contextMenu() {
    if (this._timer !== undefined) this._swallowClick = true;
    this.release();
    this.open();
  }

  open() {
    if (this.menuOpen) return;
    this.menuOpen = true;
    this._onOpen();
  }

  closed() {
    this.menuOpen = false;
  }

  /** false for the click that ends a hold */
  click(): boolean {
    const genuine = !this._swallowClick;
    this._swallowClick = false;
    return genuine;
  }

  reset() {
    this.release();
    this._swallowClick = false;
    this.menuOpen = false;
  }
}
