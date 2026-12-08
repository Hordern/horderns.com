// @ts-check
/**
 * The player's ship: where it is, how it's moving, which way it points and
 * whether it is still in its post-spawn grace period. Plain state; the
 * rules that move it live in AsteroidsGame.
 */
import { Vec2 } from '../../core/Vec2.js';

export class Ship {
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} invincibleSec  How long it can't be hit after appearing.
     */
    constructor(x, y, invincibleSec) {
        this.position = new Vec2(x, y);
        /** px/s */
        this.velocity = new Vec2();
        /** Starts pointing straight up. Canvas y grows downwards, hence minus. */
        this.angleRad = -Math.PI / 2;
        this.isThrusting = false;
        /** Seconds of invincibility left; zero once it can be hit. */
        this.invincibleSec = invincibleSec;
    }

    /** @returns {boolean} */
    get isInvincible() {
        return this.invincibleSec > 0;
    }
}
