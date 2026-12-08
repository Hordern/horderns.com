// @ts-check
/**
 * The small "pause / play" button beside the lines and boids.
 *
 * It is a real <button>, so mouse, touch and keyboard (Tab, then Enter or
 * Space) all work without extra code. Its visible text says what pressing
 * it will do, like most media players, and aria-label spells that out for
 * screen readers ("Pause the lines and boids"), so the state is always
 * announced.
 *
 * The button only reports presses. ToyScheduler decides what actually
 * runs, so pausing still respects everything else it checks (off screen,
 * hidden tab, reduced motion). With reduced motion on, nothing animates
 * anyway, and the CSS hides the button.
 */

const LABELS = Object.freeze({
    running: Object.freeze({ text: 'pause', aria: 'Pause the lines and boids' }),
    paused: Object.freeze({ text: 'play', aria: 'Play the lines and boids' }),
});

export class PauseButton {
    /** @type {HTMLButtonElement} */
    #button;
    /** @type {(isPaused: boolean) => void} */
    #onChange;
    #isPaused = false;
    #listeners = new AbortController();

    /**
     * @param {HTMLButtonElement} button
     * @param {(isPaused: boolean) => void} onChange  Called after every press.
     */
    constructor(button, onChange) {
        this.#button = button;
        this.#onChange = onChange;
        button.addEventListener('click', () => this.#toggle(), { signal: this.#listeners.signal });
        this.#show();
    }

    dispose() {
        this.#listeners.abort();
    }

    #toggle() {
        this.#isPaused = !this.#isPaused;
        this.#show();
        this.#onChange(this.#isPaused);
    }

    #show() {
        const label = this.#isPaused ? LABELS.paused : LABELS.running;
        this.#button.textContent = label.text;
        this.#button.setAttribute('aria-label', label.aria);
        this.#button.classList.toggle('is-paused', this.#isPaused);
    }
}
