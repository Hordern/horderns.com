// @ts-check
/**
 * The names of the toys. They match the data-toy attributes in index.html,
 * which is how the phone chooser buttons say which toy they pick.
 */
export const ToyName = Object.freeze({
    LINES: 'lines',
    BOIDS: 'boids',
    ASTEROIDS: 'asteroids',
});

/** @typedef {typeof ToyName[keyof typeof ToyName]} ToyNameValue */

/**
 * Turns a data-toy attribute into a ToyName, or null if it isn't one.
 * @param {string | undefined} text
 * @returns {ToyNameValue | null}
 */
export function parseToyName(text) {
    for (const name of Object.values(ToyName)) {
        if (name === text) return name;
    }
    return null;
}
