// @ts-check
/**
 * A small mutable 2D vector.
 *
 * Mutable on purpose: the animation loops run sixty times a second, and
 * allocating a fresh vector for every sum would hand the garbage collector
 * a few thousand objects per second for no reason. So methods change the
 * vector in place and return `this`, which keeps chains like
 * `v.set(a).sub(b).scale(k)` readable. Think of it as a value type that
 * you are expected to reuse.
 */
export class Vec2 {
    /**
     * @param {number} [x]
     * @param {number} [y]
     */
    constructor(x = 0, y = 0) {
        /** @type {number} */
        this.x = x;
        /** @type {number} */
        this.y = y;
    }

    /**
     * @param {number} x
     * @param {number} y
     * @returns {this}
     */
    set(x, y) {
        this.x = x;
        this.y = y;
        return this;
    }

    /**
     * @param {Vec2} other
     * @returns {this}
     */
    copy(other) {
        this.x = other.x;
        this.y = other.y;
        return this;
    }

    /**
     * @param {Vec2} other
     * @returns {this}
     */
    add(other) {
        this.x += other.x;
        this.y += other.y;
        return this;
    }

    /**
     * Adds `other * factor`, the usual "position += velocity * dt" step.
     * @param {Vec2} other
     * @param {number} factor
     * @returns {this}
     */
    addScaled(other, factor) {
        this.x += other.x * factor;
        this.y += other.y * factor;
        return this;
    }

    /**
     * @param {Vec2} other
     * @returns {this}
     */
    sub(other) {
        this.x -= other.x;
        this.y -= other.y;
        return this;
    }

    /**
     * @param {number} factor
     * @returns {this}
     */
    scale(factor) {
        this.x *= factor;
        this.y *= factor;
        return this;
    }

    /** @returns {number} */
    length() {
        return Math.hypot(this.x, this.y);
    }

    /**
     * Sets the vector to the given length, keeping its direction.
     * A zero vector stays zero, because it has no direction to keep.
     * @param {number} length
     * @returns {this}
     */
    setLength(length) {
        const current = this.length();
        if (current === 0) return this;
        return this.scale(length / current);
    }

    /**
     * Sets the vector from an angle and a length.
     * @param {number} angleRad
     * @param {number} length
     * @returns {this}
     */
    setFromAngle(angleRad, length) {
        this.x = Math.cos(angleRad) * length;
        this.y = Math.sin(angleRad) * length;
        return this;
    }

    /** @returns {number} Angle from the positive x axis, in radians. */
    angle() {
        return Math.atan2(this.y, this.x);
    }

    /**
     * Wraps the vector into [0, width) x [0, height), so something leaving
     * one edge comes back on the opposite one. The `+ width` before the
     * modulo matters: JavaScript's % keeps the sign, so -3 % 100 is -3.
     * @param {number} width
     * @param {number} height
     * @returns {this}
     */
    wrap(width, height) {
        this.x = ((this.x % width) + width) % width;
        this.y = ((this.y % height) + height) % height;
        return this;
    }
}
