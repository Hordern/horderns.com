// @ts-check
/**
 * A fixed set of small moving things (bullets, bombs, explosions) made
 * once and reused, so the game loop never creates objects as it runs.
 *
 * A "dead" body is just one with active = false. spawn() wakes the first
 * sleeping one; if they are all awake it returns null and the caller does
 * without (a shot isn't fired, an explosion isn't shown). The capacity is
 * small, so a straight scan is faster than keeping a free list.
 */

export class Body {
    active = false;
    x = 0;
    y = 0;
    vx = 0;
    vy = 0;
    /** Seconds since spawn. Explosions use it to grow and fade. */
    ageSec = 0;
    /** Units. A bomb's or explosion's radius. */
    size = 0;
}

export class BodyPool {
    /** @readonly @type {readonly Body[]} */
    items;

    /** @param {number} capacity */
    constructor(capacity) {
        const items = [];
        for (let i = 0; i < capacity; i++) items.push(new Body());
        this.items = Object.freeze(items);
    }

    /**
     * Wakes a sleeping body at the given place and speed.
     * @param {number} x
     * @param {number} y
     * @param {number} vx  units per second
     * @param {number} vy  units per second
     * @param {number} size  units
     * @returns {Body | null}
     */
    spawn(x, y, vx, vy, size) {
        const items = this.items;
        for (let i = 0; i < items.length; i++) {
            const body = items[i];
            if (body.active) continue;
            body.active = true;
            body.x = x;
            body.y = y;
            body.vx = vx;
            body.vy = vy;
            body.size = size;
            body.ageSec = 0;
            return body;
        }
        return null;
    }

    /** How many are awake. Used to cap shots and bombs on screen. */
    activeCount() {
        let count = 0;
        const items = this.items;
        for (let i = 0; i < items.length; i++) if (items[i].active) count++;
        return count;
    }

    clear() {
        for (const body of this.items) body.active = false;
    }
}
