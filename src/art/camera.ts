// Camera framing. The view is always centered on the first bulb; only the zoom changes.
// `span` = world units across the shorter side of the screen.

import { MIN_SPAN } from '../core/view';

export { MIN_SPAN, autoSpan } from '../core/view';

/** Closest the player can pinch in. They can never zoom out past the auto view: the growing scale is earned. */
export const USER_MIN_SPAN = 0.12;

export class Camera {
  /** Shown span, in log space so zooming feels even at every scale. */
  logSpan = Math.log(MIN_SPAN);
  /** Pinch/wheel offset (log). Drifts back to 0 once the player lets go. */
  userLog = 0;
  private idleFor = 0;

  /** Jump straight to the target (on load). */
  snap(target: number) {
    this.logSpan = Math.log(target);
    this.userLog = 0;
  }

  /** Ease toward the target, at most e× per second so every layer is seen on the way out. */
  update(target: number, dt: number) {
    const d = Math.log(target) - this.logSpan;
    const step = d * (1 - Math.exp(-dt * 3));
    const max = 1.0 * dt;
    this.logSpan += Math.max(-max, Math.min(max, step));
    this.idleFor += dt;
    if (this.idleFor > 1.2) this.userLog *= Math.exp(-dt * 2.2);
    if (Math.abs(this.userLog) < 1e-4) this.userLog = 0;
  }

  /** Add a zoom offset from the player (negative = zoom in; zooming out stops at the auto view). */
  look(deltaLog: number) {
    this.setUser(this.userLog + deltaLog);
  }

  setUser(userLog: number) {
    const lo = Math.log(USER_MIN_SPAN) - this.logSpan;
    this.userLog = Math.max(lo, Math.min(0, userLog));
    this.idleFor = 0;
  }

  /** Keep the player's offset while a finger is down. */
  hold() {
    this.idleFor = 0;
  }

  get span() {
    return Math.exp(this.logSpan + this.userLog);
  }
}
