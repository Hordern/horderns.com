// @ts-check
/**
 * The player's ship: where it is and how it moves.
 *
 * The cave scrolls under the ship at a steady speed, so the ship is
 * always carried forward with the camera. The arrow keys move it within
 * the view: up and down freely, left and right within a zone at the left
 * of the screen (rules.shipZoneUnits wide). It can't stop, and it can't
 * go back.
 *
 * With the fuel gone it loses lift: up does nothing and it sinks at
 * rules.sinkUnitsPerSec until it meets the floor.
 */

/** The ship's size in units. The renderer draws to the same size. */
export const SHIP_SIZE = Object.freeze({ widthUnits: 14, heightUnits: 7 });

/**
 * Where the ship is tested against rock, as offsets from its centre:
 * the nose, the top and bottom of the tail, and the middle of the top and
 * belly. Five points are enough for a dart this size against a cave whose
 * edges are straight lines at least a column apart.
 */
const HIT_POINTS = Object.freeze([
    [SHIP_SIZE.widthUnits / 2, 0],
    [-SHIP_SIZE.widthUnits / 2, -SHIP_SIZE.heightUnits / 2],
    [-SHIP_SIZE.widthUnits / 2, SHIP_SIZE.heightUnits / 2],
    [0, -SHIP_SIZE.heightUnits / 2],
    [0, SHIP_SIZE.heightUnits / 2],
]);

/** The closest the ship's tail may come to the left edge of the view. */
const LEFT_MARGIN_UNITS = 8;

export class Ship {
    /** Centre, in world units. */
    x = 0;
    y = 0;
    /** -1, 0 or 1: which way the player is steering, for the renderer's flame. */
    thrust = 0;

    /**
     * Puts the ship at the left of the view, halfway between ceiling and
     * floor, for the start of a level or after a crash.
     * @param {number} cameraX
     * @param {import('./Terrain.js').Terrain} terrain
     */
    placeAt(cameraX, terrain) {
        this.x = cameraX + LEFT_MARGIN_UNITS + SHIP_SIZE.widthUnits * 3;
        this.y = (terrain.ceilingAt(this.x) + terrain.floorAt(this.x)) / 2;
        this.thrust = 0;
    }

    /**
     * @param {number} dtSec
     * @param {import('./InputState.js').InputState} input
     * @param {Readonly<Record<string, number>>} rules
     * @param {number} cameraX  after this step's scroll
     * @param {number} scrolledUnits  how far the camera moved this step
     * @param {number} viewHeightUnits
     * @param {boolean} hasFuel
     */
    update(dtSec, input, rules, cameraX, scrolledUnits, viewHeightUnits, hasFuel) {
        const step = rules.shipUnitsPerSec * dtSec;
        const dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
        let dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
        this.thrust = dx;

        this.x += scrolledUnits + dx * step;
        if (hasFuel) {
            this.y += dy * step;
        } else {
            if (dy < 0) dy = 0;
            this.y += rules.sinkUnitsPerSec * dtSec + dy * step;
        }

        const minX = cameraX + LEFT_MARGIN_UNITS + SHIP_SIZE.widthUnits / 2;
        const maxX = cameraX + rules.shipZoneUnits - SHIP_SIZE.widthUnits / 2;
        if (this.x < minX) this.x = minX;
        else if (this.x > maxX) this.x = Math.max(minX, maxX);

        const halfHeight = SHIP_SIZE.heightUnits / 2;
        if (this.y < halfHeight) this.y = halfHeight;
        else if (this.y > viewHeightUnits - halfHeight) this.y = viewHeightUnits - halfHeight;
    }

    /**
     * True if any part of the ship is inside rock.
     * @param {import('./Terrain.js').Terrain} terrain
     */
    touchesRock(terrain) {
        for (let i = 0; i < HIT_POINTS.length; i++) {
            const point = HIT_POINTS[i];
            if (terrain.isSolid(this.x + point[0], this.y + point[1])) return true;
        }
        return false;
    }
}
