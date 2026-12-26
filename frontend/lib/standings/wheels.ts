/** The wheels under the hand: they turn as far as the car would have rolled, and the eye never sees them turn back. */

/**
 * The spokes are this far apart, in degrees, and the slots of one shade round the rim are closer. A wheel that turns half
 * of that between two frames looks still, and past it, it looks as if it rolls backward: so its speed has a limit, and it
 * never falls far behind the hand.
 */
export const SPOKE = 24;
export const SLOT = 15;
const FASTEST = 420;
/** The most they turn between two frames, however slowly the screen draws them */
const A_FRAME = SLOT * 0.47;
const BEHIND = 72;

export class Wheels {
  /** Where they are and where the hand has sent them, in degrees; more is forward */
  at = 0;
  private want = 0;

  get still() {
    return this.at === this.want;
  }

  /** The hand moved the car this many degrees of a turn on, or back. */
  turn(degrees: number) {
    const left = this.want - this.at;
    // A hand that turned round leaves what was still to come undone
    const next = (left * degrees < 0 ? 0 : left) + degrees;
    this.want = this.at + Math.min(BEHIND, Math.max(-BEHIND, next));
  }

  /** This many seconds later. */
  step(seconds: number) {
    const dt = Math.min(0.05, Math.max(0.001, seconds));
    const left = this.want - this.at;
    const most = Math.min(A_FRAME, FASTEST * dt);
    this.at += Math.min(most, Math.max(-most, left * (1 - Math.exp(-dt * 13))));
    if (Math.abs(this.want - this.at) < 0.05) this.at = this.want;
  }

  /** There at once (reduced motion). */
  settle() {
    this.at = this.want;
  }
}
