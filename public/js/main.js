// @ts-check
/**
 * The homepage's main(): finds the elements, builds the toys and the
 * scheduler that runs them, and starts everything. No toy logic lives here.
 *
 * Each toy is built inside its own try/catch, so one that fails (no canvas,
 * no WebGL, the CDN down) leaves the others and the rest of the page alone.
 */
import { readPalette } from './core/palette.js';
import { ToyName, parseToyName } from './core/ToyName.js';
import { ToyScheduler } from './core/ToyScheduler.js';
import { BoidsToy } from './toys/BoidsToy.js';

/**
 * The phone breakpoint. CSS media queries can't read custom properties, so
 * this is the JavaScript copy of the value noted in css/tokens.css. Keep
 * the two in step.
 */
const PHONE_MEDIA_QUERY = '(max-width: 767.98px)';
const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

/**
 * Looks up an element that index.html is expected to contain.
 * @template {HTMLElement} T
 * @param {string} id
 * @param {new () => T} type
 * @returns {T}
 */
function requireElement(id, type) {
    const element = document.getElementById(id);
    if (!(element instanceof type)) throw new Error(`Missing #${id} on the page.`);
    return element;
}

/**
 * @param {string} what
 * @param {unknown} error
 */
function reportToyFailure(what, error) {
    console.warn(`${what} could not start, so it is left out.`, error);
}

function main() {
    const palette = readPalette(document.documentElement);
    const scheduler = new ToyScheduler({
        phoneQuery: window.matchMedia(PHONE_MEDIA_QUERY),
        reducedMotionQuery: window.matchMedia(REDUCED_MOTION_MEDIA_QUERY),
        document,
        initialChoice: ToyName.BOIDS,
    });

    try {
        const boids = new BoidsToy(
            requireElement('boids-panel', HTMLElement),
            requireElement('boids-canvas', HTMLCanvasElement),
            palette,
        );
        scheduler.add(ToyName.BOIDS, boids);
    } catch (error) {
        reportToyFailure('Boids', error);
    }

    // Temporary bridge while the chooser still lives in the inline script:
    // tell this scheduler about the phone choice too.
    for (const button of document.querySelectorAll('.toy-chooser button')) {
        if (!(button instanceof HTMLElement)) continue;
        button.addEventListener('click', () => {
            const name = parseToyName(button.dataset.toy);
            if (name) scheduler.choose(name);
        });
    }
}

main();
