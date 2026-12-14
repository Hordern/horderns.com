// @ts-check
/**
 * The score, lives, fuel gauge and messages around the game board, in
 * plain HTML rather than drawn by Pixi: the text stays crisp, uses the
 * site's fonts, and screen readers can read the messages.
 *
 * update() runs every frame, but only touches the page when a value it
 * shows has changed. Writing to the DOM 60 times a second would cost far
 * more than the whole game.
 */

/**
 * @typedef {{
 *   level: HTMLElement,
 *   score: HTMLElement,
 *   lives: HTMLElement,
 *   fuelFill: HTMLElement,
 *   fuel: HTMLElement,
 *   message: HTMLElement,
 *   messageTitle: HTMLElement,
 *   messageHint: HTMLElement,
 *   stats: HTMLElement,
 * }} HudElements
 */

/** Below this share of a full tank, the gauge shows a warning. */
const LOW_FUEL_SHARE = 0.25;
/** The gauge moves in steps of 1/this, so it doesn't redraw every frame. */
const FUEL_STEPS = 200;

export class Hud {
    #el;
    #score = -1;
    #lives = -1;
    #fuelStep = -1;
    #lowFuel = false;
    #level = '';
    #title = '';
    #hint = '';

    /** @param {HudElements} elements */
    constructor(elements) {
        this.#el = elements;
    }

    /** @param {string} text */
    setLevel(text) {
        if (text === this.#level) return;
        this.#level = text;
        this.#el.level.textContent = text;
    }

    /**
     * @param {number} score
     * @param {number} lives
     * @param {number} fuelShare  0 to 1
     */
    update(score, lives, fuelShare) {
        if (score !== this.#score) {
            this.#score = score;
            this.#el.score.textContent = String(score);
        }
        if (lives !== this.#lives) {
            this.#lives = lives;
            this.#el.lives.textContent = String(lives);
        }
        const step = Math.round(Math.max(0, Math.min(1, fuelShare)) * FUEL_STEPS);
        if (step !== this.#fuelStep) {
            this.#fuelStep = step;
            this.#el.fuelFill.style.transform = `scaleX(${step / FUEL_STEPS})`;
            const low = fuelShare < LOW_FUEL_SHARE;
            if (low !== this.#lowFuel) {
                this.#lowFuel = low;
                this.#el.fuel.classList.toggle('is-low', low);
            }
        }
    }

    /**
     * Shows a message over the board, or hides it when the title is empty.
     * @param {string} title
     * @param {string} hint
     */
    showMessage(title, hint) {
        if (title === this.#title && hint === this.#hint) return;
        this.#title = title;
        this.#hint = hint;
        this.#el.messageTitle.textContent = title;
        this.#el.messageHint.textContent = hint;
        this.#el.message.hidden = !title;
    }

    /** @param {boolean} visible */
    showStats(visible) {
        this.#el.stats.hidden = !visible;
    }

    /** @param {Readonly<import('./GameLoop.js').LoopStats>} stats */
    writeStats(stats) {
        if (this.#el.stats.hidden) return;
        this.#el.stats.textContent =
            `fps      ${stats.fps.toFixed(1)}\n` +
            `frame    ${stats.frameMs.toFixed(2)} ms\n` +
            `update   ${stats.updateMs.toFixed(3)} ms\n` +
            `render   ${stats.renderMs.toFixed(3)} ms\n` +
            `steps    ${stats.stepsPerFrame.toFixed(2)} / frame\n` +
            `dropped  ${stats.droppedMs.toFixed(0)} ms`;
    }
}
