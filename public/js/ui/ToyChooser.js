// @ts-check
/**
 * The small "lines · boids · asteroids" chooser shown above the toys on
 * phones, where there is only room for one toy at a time.
 *
 * It is a group of real <button>s, so touch, mouse and keyboard (Tab, then
 * Enter or Space) all work without extra code. aria-pressed tells screen
 * readers which one is selected, and the CSS underlines it. The choice is
 * also written to the container's data-toy attribute, which the CSS uses to
 * show the matching panel.
 *
 * On larger screens the chooser is hidden by CSS and its choice is ignored
 * by the scheduler, so it can stay alive without getting in the way.
 *
 * A toy that can't run (no WebGL, a broken canvas) is left out: its button
 * is hidden, and if it was the current choice the chooser moves on to the
 * first toy that still works.
 */
import { parseToyName } from '../core/ToyName.js';

/** @typedef {import('../core/ToyName.js').ToyNameValue} ToyNameValue */

export class ToyChooser {
    /** @type {HTMLElement} */
    #container;
    /** @type {HTMLButtonElement[]} */
    #buttons;
    /** @type {(name: ToyNameValue) => void} */
    #onChoose;
    /** @type {ToyNameValue} */
    #choice;
    /** @type {Set<ToyNameValue>} Toys that couldn't start. */
    #leftOut = new Set();
    #listeners = new AbortController();

    /**
     * @param {HTMLElement} container  The element holding the chooser and the
     *   panels; its data-toy attribute drives the CSS.
     * @param {ToyNameValue} initialChoice
     * @param {(name: ToyNameValue) => void} onChoose  Called after every change.
     */
    constructor(container, initialChoice, onChoose) {
        this.#container = container;
        this.#onChoose = onChoose;
        this.#choice = initialChoice;
        this.#buttons = [...container.querySelectorAll('.toy-chooser button')]
            .filter(button => button instanceof HTMLButtonElement);

        for (const button of this.#buttons) {
            button.addEventListener('click', () => {
                const name = parseToyName(button.dataset.toy);
                if (name) this.choose(name);
            }, { signal: this.#listeners.signal });
        }
        this.#show();
    }

    /** @returns {ToyNameValue} */
    get choice() {
        return this.#choice;
    }

    /** @param {ToyNameValue} name */
    choose(name) {
        this.#choice = name;
        this.#show();
        this.#onChoose(name);
    }

    /** @returns {boolean} Whether any toy is still available. */
    get hasChoices() {
        return this.#available().length > 0;
    }

    /**
     * Hides a toy's button for good. If it was chosen, picks the first toy
     * that is still available, in the order the buttons appear.
     * @param {ToyNameValue} name
     */
    leaveOut(name) {
        this.#leftOut.add(name);
        for (const button of this.#buttons) {
            if (button.dataset.toy === name) button.hidden = true;
        }
        const next = this.#available()[0];
        if (this.#choice === name && next) this.choose(next);
    }

    dispose() {
        this.#listeners.abort();
    }

    /** @returns {ToyNameValue[]} */
    #available() {
        /** @type {ToyNameValue[]} */
        const names = [];
        for (const button of this.#buttons) {
            const name = parseToyName(button.dataset.toy);
            if (name && !this.#leftOut.has(name)) names.push(name);
        }
        return names;
    }

    #show() {
        this.#container.dataset.toy = this.#choice;
        for (const button of this.#buttons) {
            button.setAttribute('aria-pressed', String(button.dataset.toy === this.#choice));
        }
    }
}
