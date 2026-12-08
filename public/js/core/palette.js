// @ts-check
/**
 * Reads the toy and game colours from the CSS custom properties in
 * css/tokens.css, so the JavaScript never holds a colour of its own.
 * Change a token there and the toys follow.
 *
 * Called once at startup by main.js; the result is passed to the toys.
 */

/**
 * @typedef {Readonly<{
 *   toys: readonly string[],
 *   toyBackground: string,
 *   gameBackground: string,
 *   gameText: string,
 *   gameMuted: string,
 *   gameShip: string,
 *   gameFlame: string,
 * }>} Palette
 */

/** How many --toy-N colours tokens.css defines. */
const TOY_COLOUR_COUNT = 5;

/** Shown if a token is missing, so a typo is obvious rather than invisible. */
const MISSING_COLOUR = '#ff00ff';

/**
 * @param {Element} root  Usually document.documentElement, where :root lives.
 * @returns {Palette}
 */
export function readPalette(root) {
    const style = getComputedStyle(root);
    const probe = createColourProbe(root.ownerDocument);

    /** @param {string} name */
    const read = name => normaliseColour(probe, style.getPropertyValue(name).trim());

    const toys = [];
    for (let i = 1; i <= TOY_COLOUR_COUNT; i++) toys.push(read(`--toy-${i}`));

    return Object.freeze({
        toys: Object.freeze(toys),
        toyBackground: read('--toy-background'),
        gameBackground: read('--game-background'),
        gameText: read('--game-text'),
        gameMuted: read('--game-muted'),
        gameShip: read('--game-ship'),
        gameFlame: read('--game-flame'),
    });
}

/**
 * A throwaway 2D context used only to turn CSS colour text into a plain
 * hex or rgba() string. A token can legally be written as color-mix(),
 * a named colour or anything else CSS accepts; WebGL code can't read
 * most of those, but a canvas will normalise them for us.
 * @param {Document} doc
 * @returns {CanvasRenderingContext2D | null}
 */
function createColourProbe(doc) {
    return doc.createElement('canvas').getContext('2d');
}

/**
 * @param {CanvasRenderingContext2D | null} probe
 * @param {string} cssColour
 * @returns {string}
 */
function normaliseColour(probe, cssColour) {
    if (!cssColour) return MISSING_COLOUR;
    if (!probe) return cssColour;
    // An invalid colour is silently ignored by the canvas, so reset to a
    // known value first and treat "unchanged" as "couldn't parse".
    probe.fillStyle = MISSING_COLOUR;
    probe.fillStyle = cssColour;
    return String(probe.fillStyle);
}
