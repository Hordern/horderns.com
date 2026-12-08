// @ts-check
/**
 * The homepage's main(): finds the elements, builds the toys, the scheduler
 * that runs them and the phone chooser, and starts everything. No toy
 * logic lives here.
 *
 * Each toy is built inside its own try/catch, so one that fails (no canvas,
 * no WebGL, the CDN down) leaves the others and the rest of the page alone.
 * Lines loads its library over the network, so it joins a moment later.
 *
 * The page lives as long as the tab, so nothing here is ever disposed; the
 * classes still clean up properly if they are.
 */
import { readPalette } from './core/palette.js';
import { ToyName } from './core/ToyName.js';
import { ToyScheduler } from './core/ToyScheduler.js';
import { ToyChooser } from './ui/ToyChooser.js';
import { BoidsToy } from './toys/BoidsToy.js';
import { LinesToy } from './toys/LinesToy.js';
import { GamePanel } from './toys/asteroids/GamePanel.js';

/** @typedef {import('./core/palette.js').Palette} Palette */

/**
 * The phone breakpoint. CSS media queries can't read custom properties, so
 * this is the JavaScript copy of the value noted in css/tokens.css. Keep
 * the two in step.
 */
const PHONE_MEDIA_QUERY = '(max-width: 767.98px)';
const REDUCED_MOTION_MEDIA_QUERY = '(prefers-reduced-motion: reduce)';

/** Phones start on Boids: it needs no library and looks good straight away. */
const FIRST_CHOICE = ToyName.BOIDS;

/**
 * Looks up an element that index.html is expected to contain.
 * @template {Element} T
 * @param {string} selector
 * @param {new () => T} type
 * @returns {T}
 */
function requireElement(selector, type) {
    const element = document.querySelector(selector);
    if (!(element instanceof type)) throw new Error(`Missing ${selector} on the page.`);
    return element;
}

/**
 * @param {string} what
 * @param {unknown} error
 */
function reportFailure(what, error) {
    console.warn(`${what} could not start, so it is left out.`, error);
}

/**
 * @param {ToyScheduler} scheduler
 * @param {Palette} palette
 */
function startBoids(scheduler, palette) {
    try {
        const boids = new BoidsToy(
            requireElement('#boids-panel', HTMLElement),
            requireElement('#boids-canvas', HTMLCanvasElement),
            palette,
        );
        scheduler.add(ToyName.BOIDS, boids);
    } catch (error) {
        reportFailure('Boids', error);
    }
}

/**
 * Loads OGL and starts the lines. If either step fails, the lines panel is
 * hidden (the CSS behind .no-lines) and the phone chooser moves off it.
 * @param {ToyScheduler} scheduler
 * @param {ToyChooser} chooser
 * @param {HTMLElement} toys
 * @param {Palette} palette
 */
async function startLines(scheduler, chooser, toys, palette) {
    try {
        const ogl = await LinesToy.loadLibrary();
        const lines = new LinesToy(requireElement('#lines-panel', HTMLElement), palette, ogl);
        scheduler.add(ToyName.LINES, lines);
    } catch (error) {
        reportFailure('Lines', error);
        toys.classList.add('no-lines');
        if (chooser.choice === ToyName.LINES) chooser.choose(ToyName.BOIDS);
    }
}

/** @param {Palette} palette */
function startAsteroids(palette) {
    try {
        new GamePanel({
            panel: requireElement('#snake-panel', HTMLElement),
            bar: requireElement('#snake-chrome', HTMLElement),
            closeButton: requireElement('#snake-win-btn', HTMLElement),
            board: requireElement('#snake-panel .snake-body', HTMLElement),
            canvas: requireElement('#snake-canvas', HTMLCanvasElement),
            scrim: requireElement('#snake-scrim', HTMLElement),
            score: requireElement('#snake-score', HTMLElement),
            tip: requireElement('#snake-tip', HTMLElement),
            touchButtons: [...document.querySelectorAll('#touch-controls .touch-btn')]
                .filter(button => button instanceof HTMLElement),
        }, palette, document);
    } catch (error) {
        reportFailure('Asteroids', error);
    }
}

function main() {
    const palette = readPalette(document.documentElement);
    const toys = requireElement('#toys', HTMLElement);

    const scheduler = new ToyScheduler({
        phoneQuery: window.matchMedia(PHONE_MEDIA_QUERY),
        reducedMotionQuery: window.matchMedia(REDUCED_MOTION_MEDIA_QUERY),
        document,
        initialChoice: FIRST_CHOICE,
    });
    const chooser = new ToyChooser(toys, FIRST_CHOICE, name => scheduler.choose(name));

    startBoids(scheduler, palette);
    startAsteroids(palette);
    void startLines(scheduler, chooser, toys, palette);
}

main();
