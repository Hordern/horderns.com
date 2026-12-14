// @ts-check
/**
 * Something placed in the cave by the level: a rocket, fuel tank, target
 * or mine. One class covers all four, because they differ only in size,
 * where they sit and a couple of lines of behaviour:
 *
 * - Ground things (rocket, fuel, target) sit on the floor at their column.
 * - A rocket waits until the ship comes within its launch distance, then
 *   flies straight up until it is shot, hits the ship, or hits the ceiling.
 *   Each rocket's distance is varied a little (see #launchDistance), so a
 *   row of them goes up one after another instead of all at once.
 * - A mine floats at its height and bobs up and down on a sine wave. Each
 *   mine starts at a different point on the wave, so a group doesn't move
 *   in lockstep.
 *
 * The variations come from the column number, not Math.random(), so a
 * level always plays the same way and the tests can rely on it.
 */
import { EntityType, isGroundType } from './Level.js';

export const EntityState = Object.freeze({
    WAITING: 'waiting',
    FLYING: 'flying',
    DEAD: 'dead',
});

/** Size in units, by type. The renderer draws to the same sizes. */
export const ENTITY_SIZES = Object.freeze({
    [EntityType.ROCKET]: Object.freeze({ widthUnits: 6, heightUnits: 14 }),
    [EntityType.FUEL]:   Object.freeze({ widthUnits: 14, heightUnits: 12 }),
    [EntityType.TARGET]: Object.freeze({ widthUnits: 14, heightUnits: 10 }),
    [EntityType.MINE]:   Object.freeze({ widthUnits: 10, heightUnits: 10 }),
});

/** The golden ratio's fractional part spreads whole numbers evenly over 0..1. */
const SPREAD = 0.6180339887;
/** The nearest a rocket launches, as a share of its full launch distance. */
const MIN_LAUNCH_SHARE = 0.55;

export class Entity {
    /** @readonly @type {string} */ type;
    /** @readonly @type {number} */ col;
    /** @readonly @type {number} */ widthUnits;
    /** @readonly @type {number} */ heightUnits;
    /** Centre, in world units. */
    x = 0;
    y = 0;
    /** @type {string} An EntityState. */
    state = EntityState.WAITING;
    /** For mines: the centre of the bob. For ground things: where they rest. */
    #restY = 0;
    /** Radians. Where on its bob a mine starts. */
    #phase = 0;
    /** 0..1, from the column, so each rocket launches at its own distance. */
    #spread = 0;

    /**
     * @param {import('./Level.js').EntitySpec} spec
     * @param {import('./Terrain.js').Terrain} terrain
     */
    constructor(spec, terrain) {
        this.type = spec.type;
        this.col = spec.col;
        const size = /** @type {Readonly<Record<string, { widthUnits: number, heightUnits: number }>>} */ (ENTITY_SIZES)[spec.type];
        this.widthUnits = size.widthUnits;
        this.heightUnits = size.heightUnits;
        this.#spread = (spec.col * SPREAD) % 1;
        this.#phase = this.#spread * Math.PI * 2;
        this.x = terrain.columnX(spec.col);
        this.#restY = isGroundType(spec.type)
            ? terrain.floorAt(this.x) - this.heightUnits / 2
            : /** @type {number} */ (spec.y);
        this.reset();
    }

    get isGround() { return this.type !== EntityType.MINE; }
    get isAlive() { return this.state !== EntityState.DEAD; }

    /** Back to how the level placed it, for a fresh start or after a crash. */
    reset() {
        this.state = EntityState.WAITING;
        this.y = this.#restY;
    }

    /**
     * @param {number} dtSec
     * @param {number} timeSec  since the level started, for the mine's bob
     * @param {number} shipX
     * @param {Readonly<Record<string, number>>} rules
     * @param {import('./Terrain.js').Terrain} terrain
     * @returns {boolean} true if a rocket hit the ceiling this step
     */
    update(dtSec, timeSec, shipX, rules, terrain) {
        if (this.state === EntityState.DEAD) return false;
        if (this.type === EntityType.MINE) {
            this.y = this.#restY + rules.mineAmplitudeUnits * Math.sin(2 * Math.PI * rules.mineFrequencyHz * timeSec + this.#phase);
            return false;
        }
        if (this.type !== EntityType.ROCKET) return false;

        if (this.state === EntityState.WAITING) {
            if (this.x - shipX < this.#launchDistance(rules)) this.state = EntityState.FLYING;
            return false;
        }
        this.y -= rules.rocketUnitsPerSec * dtSec;
        if (this.y - this.heightUnits / 2 <= terrain.ceilingAt(this.x)) {
            this.state = EntityState.DEAD;
            return true;
        }
        return false;
    }

    /**
     * True if the point is inside this thing, with the box grown by the
     * given margin (a bullet's or bomb's own size).
     * @param {number} x
     * @param {number} y
     * @param {number} marginUnits
     */
    contains(x, y, marginUnits) {
        return Math.abs(x - this.x) <= this.widthUnits / 2 + marginUnits
            && Math.abs(y - this.y) <= this.heightUnits / 2 + marginUnits;
    }

    /**
     * True if this thing's box overlaps the given box (centre and size).
     * @param {number} x
     * @param {number} y
     * @param {number} widthUnits
     * @param {number} heightUnits
     */
    overlaps(x, y, widthUnits, heightUnits) {
        return Math.abs(x - this.x) * 2 < widthUnits + this.widthUnits
            && Math.abs(y - this.y) * 2 < heightUnits + this.heightUnits;
    }

    /** @param {Readonly<Record<string, number>>} rules */
    #launchDistance(rules) {
        return rules.rocketTriggerUnits * (MIN_LAUNCH_SHARE + (1 - MIN_LAUNCH_SHARE) * this.#spread);
    }
}
