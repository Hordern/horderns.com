// @ts-check
/**
 * A rock. It drifts and spins at a steady rate, and when shot it breaks
 * into two of the next size down, until the small ones just vanish.
 *
 * Its outline is a circle with each corner pulled in by a random amount,
 * which is enough to look like a rock. Collisions ignore the outline and
 * treat the rock as a circle of its full radius: slightly generous to the
 * player, and nobody has ever complained.
 */
import { Vec2 } from '../../core/Vec2.js';
import { randomAngleRad, randomBetween, randomSigned } from '../../core/random.js';

export const AsteroidSize = Object.freeze({
    LARGE: 'large',
    MEDIUM: 'medium',
    SMALL: 'small',
});

/** @typedef {typeof AsteroidSize[keyof typeof AsteroidSize]} AsteroidSizeValue */

/**
 * @typedef {Readonly<{
 *   radiusPx: number,
 *   corners: number,
 *   speedPxPerSec: number,
 *   points: number,
 *   splitsInto: AsteroidSizeValue | null,
 * }>} AsteroidKind
 */

/** @type {Readonly<Record<AsteroidSizeValue, AsteroidKind>>} */
export const ASTEROID_KINDS = Object.freeze({
    [AsteroidSize.LARGE]: Object.freeze({ radiusPx: 34, corners: 11, speedPxPerSec: 33, points: 20, splitsInto: AsteroidSize.MEDIUM }),
    [AsteroidSize.MEDIUM]: Object.freeze({ radiusPx: 19, corners: 8, speedPxPerSec: 60, points: 50, splitsInto: AsteroidSize.SMALL }),
    [AsteroidSize.SMALL]: Object.freeze({ radiusPx: 9, corners: 6, speedPxPerSec: 102, points: 100, splitsInto: null }),
});

const ASTEROID_SHAPE = Object.freeze({
    /** Corners sit between this fraction of the radius and the full radius. */
    minCornerFraction: 0.65,
    /** Speed varies by this factor either way, so a wave doesn't move in lockstep. */
    speedVariationMin: 0.7,
    speedVariationMax: 1.3,
    maxSpinRadPerSec: 1.05,
});

export class Asteroid {
    /**
     * @param {number} x
     * @param {number} y
     * @param {AsteroidSizeValue} size
     * @param {number} colourIndex  Which toy colour to draw it in; the
     *   renderer owns the actual colours.
     */
    constructor(x, y, size, colourIndex) {
        const kind = ASTEROID_KINDS[size];
        /** @readonly */
        this.size = size;
        /** @readonly */
        this.radiusPx = kind.radiusPx;
        /** @readonly */
        this.colourIndex = colourIndex;

        this.position = new Vec2(x, y);
        const speed = kind.speedPxPerSec * randomBetween(ASTEROID_SHAPE.speedVariationMin, ASTEROID_SHAPE.speedVariationMax);
        /** px/s */
        this.velocity = new Vec2().setFromAngle(randomAngleRad(), speed);
        this.angleRad = 0;
        /** @readonly */
        this.spinRadPerSec = randomSigned() * ASTEROID_SHAPE.maxSpinRadPerSec;

        /** @type {readonly Vec2[]} The outline, relative to the centre, before rotation. */
        this.outline = Asteroid.#makeOutline(kind);
    }

    /**
     * @param {AsteroidKind} kind
     * @returns {readonly Vec2[]}
     */
    static #makeOutline(kind) {
        const outline = [];
        for (let i = 0; i < kind.corners; i++) {
            const angle = (i / kind.corners) * Math.PI * 2;
            const distance = kind.radiusPx * randomBetween(ASTEROID_SHAPE.minCornerFraction, 1);
            outline.push(new Vec2().setFromAngle(angle, distance));
        }
        return Object.freeze(outline);
    }
}
