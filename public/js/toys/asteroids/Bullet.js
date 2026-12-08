// @ts-check
/**
 * One shot from the ship. It flies in a straight line, wraps at the edges
 * like everything else, and fizzles out after a fixed time.
 */
import { Vec2 } from '../../core/Vec2.js';

export class Bullet {
    /**
     * @param {Vec2} position  Copied, not kept.
     * @param {Vec2} velocity  In px/s. Copied, not kept.
     * @param {number} lifeSec
     */
    constructor(position, velocity, lifeSec) {
        this.position = new Vec2().copy(position);
        this.velocity = new Vec2().copy(velocity);
        /** Seconds until it disappears. */
        this.lifeSec = lifeSec;
    }
}
