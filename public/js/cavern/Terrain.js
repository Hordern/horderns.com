// @ts-check
/**
 * The cave's shape, as the game and the renderer see it.
 *
 * A level lists a ceiling height and a floor height for each column.
 * Column i sits at x = i * columnWidthUnits. Between two columns the edge
 * is a straight line, so the height at any x is a blend (a linear
 * interpolation) of the two columns either side. The renderer draws the
 * same straight lines, so what you see is exactly what you hit.
 *
 * y grows downwards. Rock is anything above the ceiling line (smaller y)
 * or below the floor line (larger y).
 *
 * The heights are copied into Float32Arrays once, which keeps lookups in
 * the game loop to two array reads and a multiply.
 */

export class Terrain {
    /** @type {Float32Array} */ #ceiling;
    /** @type {Float32Array} */ #floor;
    /** @type {number} */ #columnWidth;
    /** @type {number} */ #inverseColumnWidth;
    /** @type {number} */ #lastColumn;

    /**
     * @param {{ columnWidthUnits: number, ceiling: readonly number[], floor: readonly number[] }} terrain
     */
    constructor(terrain) {
        this.#ceiling = Float32Array.from(terrain.ceiling);
        this.#floor = Float32Array.from(terrain.floor);
        this.#columnWidth = terrain.columnWidthUnits;
        this.#inverseColumnWidth = 1 / terrain.columnWidthUnits;
        this.#lastColumn = terrain.floor.length - 1;
    }

    /** Distance from the first column to the last, in units. */
    get lengthUnits() { return this.#lastColumn * this.#columnWidth; }
    get columnWidthUnits() { return this.#columnWidth; }
    get columnCount() { return this.#lastColumn + 1; }

    /** @param {number} col */
    columnX(col) { return col * this.#columnWidth; }

    /**
     * The column under x, rounded to the nearest. Clamped to the cave.
     * @param {number} x
     */
    columnAt(x) {
        const col = Math.round(x * this.#inverseColumnWidth);
        return col < 0 ? 0 : col > this.#lastColumn ? this.#lastColumn : col;
    }

    /** @param {number} x */
    ceilingAt(x) { return this.#heightAt(this.#ceiling, x); }

    /** @param {number} x */
    floorAt(x) { return this.#heightAt(this.#floor, x); }

    /**
     * True if the point is inside rock. Outside the cave's two ends counts
     * as the end column's heights carried on.
     * @param {number} x
     * @param {number} y
     */
    isSolid(x, y) {
        return y > this.#heightAt(this.#floor, x) || y < this.#heightAt(this.#ceiling, x);
    }

    /**
     * @param {Float32Array} heights
     * @param {number} x
     */
    #heightAt(heights, x) {
        const position = x * this.#inverseColumnWidth;
        if (position <= 0) return heights[0];
        if (position >= this.#lastColumn) return heights[this.#lastColumn];
        const left = position | 0;   // the same as Math.floor for positive numbers, and cheaper
        const blend = position - left;
        return heights[left] + (heights[left + 1] - heights[left]) * blend;
    }
}
