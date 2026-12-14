// @ts-check
/**
 * Reads the toy and game colours, and the font the game writes with, from
 * the CSS custom properties in css/tokens.css, so the JavaScript never
 * holds a colour of its own. Change a token there and the toys follow.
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
 *   gameFont: string,
 * }>} Palette
 */

/** How many --toy-N colours tokens.css defines. */
const TOY_COLOUR_COUNT = 5;

/**
 * Used when a token is missing or can't be parsed. Deliberately not a
 * colour value: tokens.css is the only place those are allowed.
 */
const MISSING_COLOUR = 'transparent';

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
        gameFont: style.getPropertyValue('--font-sans').trim() || 'sans-serif',
    });
}

/**
 * Reads a set of colour tokens by name, for code outside the homepage toys
 * (the Cavern game) that wants the same treatment: every colour comes from
 * tokens.css, normalised to text a canvas or WebGL library understands.
 * @template {string} K
 * @param {Element} root  Usually document.documentElement.
 * @param {Readonly<Record<K, string>>} tokens  key -> custom property name
 * @returns {Readonly<Record<K, string>>}
 */
export function readColourTokens(root, tokens) {
    const style = getComputedStyle(root);
    const probe = createColourProbe(root.ownerDocument);
    /** @type {Record<string, string>} */
    const colours = {};
    for (const [key, name] of Object.entries(tokens)) {
        colours[key] = normaliseColour(probe, style.getPropertyValue(/** @type {string} */ (name)).trim());
    }
    return Object.freeze(/** @type {Record<K, string>} */ (colours));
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
    if (!cssColour) {
        console.warn('A toy colour token is missing from tokens.css.');
        return MISSING_COLOUR;
    }
    if (!probe) return cssColour;
    // A canvas silently ignores a colour it can't parse, so reset to a
    // known value first; an unparseable token comes out transparent.
    probe.fillStyle = MISSING_COLOUR;
    probe.fillStyle = cssColour;
    return String(probe.fillStyle);
}
