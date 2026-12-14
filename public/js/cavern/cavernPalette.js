// @ts-check
/**
 * The colours Cavern draws with, read once at startup from the --cavern-*
 * tokens in css/tokens.css. The game's code holds no colours of its own.
 */
import { readColourTokens } from '../core/palette.js';

const CAVERN_TOKENS = Object.freeze({
    sky: '--cavern-sky',
    rock: '--cavern-rock',
    rockEdge: '--cavern-rock-edge',
    ship: '--cavern-ship',
    flame: '--cavern-flame',
    rocket: '--cavern-rocket',
    fuel: '--cavern-fuel',
    target: '--cavern-target',
    mine: '--cavern-mine',
    shot: '--cavern-shot',
    bomb: '--cavern-bomb',
    blast: '--cavern-blast',
    marker: '--cavern-marker',
    highlight: '--cavern-highlight',
});

/** @typedef {Readonly<Record<keyof typeof CAVERN_TOKENS, string>>} CavernPalette */

/**
 * @param {Element} root  Usually document.documentElement.
 * @returns {CavernPalette}
 */
export function readCavernPalette(root) {
    return readColourTokens(root, CAVERN_TOKENS);
}
