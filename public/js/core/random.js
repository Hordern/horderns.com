// @ts-check
/**
 * Tiny random helpers shared by the toys. Math.random() is fine here:
 * nothing depends on the numbers being unpredictable, only on them
 * looking a bit organic.
 */

/**
 * A random number in [min, max).
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function randomBetween(min, max) {
    return min + Math.random() * (max - min);
}

/**
 * A random angle in [0, 2π), in radians.
 * @returns {number}
 */
export function randomAngleRad() {
    return Math.random() * Math.PI * 2;
}

/**
 * A random number in [-1, 1), for jitter that should average out to zero.
 * @returns {number}
 */
export function randomSigned() {
    return Math.random() * 2 - 1;
}
