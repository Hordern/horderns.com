// @ts-check
/**
 * The homepage's main(): finds the elements, builds the toys, the scheduler
 * that runs them, the phone chooser and the pause button, and starts
 * everything. No toy logic lives here.
 *
 * Each toy is built inside its own try/catch, so one that fails (no canvas,
 * no WebGL, the library file missing) leaves the others and the rest of
 * the page alone. A toy that fails is left out: its panel and its chooser
 * button are hidden by the CSS behind the .no-<toy> classes, and on phones
 * the chooser moves to a toy that works. If every toy fails, the whole toy
 * area is hidden. Lines loads its library first, so it joins a moment
 * later, and can also drop out later if it loses WebGL for good.
 *
 * Without JavaScript none of this runs; css/no-js.css hides the toys so the
 * page shows no empty panels or dead buttons.
 *
 * The page lives as long as the tab, so nothing here is ever disposed; the
 * classes still clean up properly if they are.
 */
import { readPalette } from './core/palette.js';
import { ToyName } from './core/ToyName.js';
import { ToyScheduler } from './core/ToyScheduler.js';
import { ToyChooser } from './ui/ToyChooser.js';
import { PauseButton } from './ui/PauseButton.js';
import { BoidsToy } from './toys/BoidsToy.js';
import { LinesToy } from './toys/LinesToy.js';
import { GamePanel } from './toys/asteroids/GamePanel.js';

/** @typedef {import('./core/palette.js').Palette} Palette */
/** @typedef {import('./core/ToyName.js').ToyNameValue} ToyNameValue */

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
 * What every toy starter needs: somewhere to register a working toy, and a
 * way to say it couldn't start.
 * @typedef {Readonly<{
 *   scheduler: ToyScheduler,
 *   palette: Palette,
 *   leaveOut: (name: ToyNameValue, error: unknown) => void,
 * }>} ToyContext
 */

/** @param {ToyContext} context */
function startBoids(context) {
    try {
        const boids = new BoidsToy(
            requireElement('#boids-panel', HTMLElement),
            requireElement('#boids-canvas', HTMLCanvasElement),
            context.palette,
        );
        context.scheduler.add(ToyName.BOIDS, boids);
    } catch (error) {
        context.leaveOut(ToyName.BOIDS, error);
    }
}

/**
 * Loads OGL and starts the lines. If either step fails, or WebGL is lost
 * later and doesn't come back, the lines are left out.
 * @param {ToyContext} context
 */
async function startLines(context) {
    try {
        const ogl = await LinesToy.loadLibrary();
        /** @type {LinesToy | null} */
        let lines = null;
        lines = new LinesToy(requireElement('#lines-panel', HTMLElement), context.palette, ogl, () => {
            context.scheduler.remove(ToyName.LINES);
            lines?.dispose();
            context.leaveOut(ToyName.LINES, new Error('WebGL context lost'));
        });
        context.scheduler.add(ToyName.LINES, lines);
    } catch (error) {
        context.leaveOut(ToyName.LINES, error);
    }
}

/** @param {ToyContext} context */
function startAsteroids(context) {
    try {
        new GamePanel({
            playButton: requireElement('#asteroids-play', HTMLButtonElement),
            dialog: requireElement('#asteroids-dialog', HTMLDialogElement),
            closeButton: requireElement('#asteroids-close', HTMLButtonElement),
            board: requireElement('#asteroids-board', HTMLElement),
            canvas: requireElement('#asteroids-canvas', HTMLCanvasElement),
            score: requireElement('#asteroids-score', HTMLElement),
            tip: requireElement('#asteroids-tip', HTMLElement),
            touchButtons: [...document.querySelectorAll('#touch-controls .touch-btn')]
                .filter(button => button instanceof HTMLElement),
        }, context.palette, document);
    } catch (error) {
        context.leaveOut(ToyName.ASTEROIDS, error);
    }
}

function main() {
    const toys = requireElement('#toys', HTMLElement);
    try {
        const palette = readPalette(document.documentElement);
        const scheduler = new ToyScheduler({
            phoneQuery: window.matchMedia(PHONE_MEDIA_QUERY),
            reducedMotionQuery: window.matchMedia(REDUCED_MOTION_MEDIA_QUERY),
            document,
            initialChoice: FIRST_CHOICE,
        });
        const chooser = new ToyChooser(toys, FIRST_CHOICE, name => scheduler.choose(name));
        new PauseButton(requireElement('#toy-pause', HTMLButtonElement), isPaused => scheduler.setPaused(isPaused));

        /** @type {ToyContext} */
        const context = Object.freeze({
            scheduler,
            palette,
            leaveOut: (/** @type {ToyNameValue} */ name, /** @type {unknown} */ error) => {
                console.warn(`${name} isn't working, so it is left out.`, error);
                toys.classList.add(`no-${name}`);
                chooser.leaveOut(name);
                if (!chooser.hasChoices) toys.hidden = true;
            },
        });

        startBoids(context);
        startAsteroids(context);
        void startLines(context);
    } catch (error) {
        // Something shared by every toy failed: better no toys than dead ones.
        console.warn('The toys could not start, so they are hidden.', error);
        toys.hidden = true;
    }
}

main();
