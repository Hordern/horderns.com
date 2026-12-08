// @ts-check
/**
 * Turns the keyboard and the on-screen touch buttons into one set of held
 * controls for the game: left, right, thrust, fire.
 *
 * Keys are only listened for while the game is open. enable() adds the
 * listeners and disable() removes them, so the arrow keys and space bar go
 * back to scrolling the page the moment the game closes. Each enable()
 * gets its own AbortController, which removes every listener in one go.
 *
 * Space and Enter belong to a focused button, not the game: with focus on
 * the close button, Space closes the window as it should, instead of
 * firing. Escape isn't handled here at all; the <dialog> deals with it.
 *
 * Anything held is let go when the window loses focus or the tab is
 * hidden, because the keyup or pointerup for it may never arrive.
 *
 * The touch buttons use pointer events and call preventDefault() on
 * pointerdown, so holding a button doesn't select text or start a scroll.
 * pointerleave and pointercancel count as letting go, so a thumb sliding
 * off a button never leaves the ship spinning.
 */

/** @typedef {import('./AsteroidsGame.js').Controls} Controls */

export const Control = Object.freeze({
    LEFT: 'left',
    RIGHT: 'right',
    THRUST: 'thrust',
    FIRE: 'fire',
});

/** @typedef {typeof Control[keyof typeof Control]} ControlValue */

/** Keyboard keys (and the touch buttons' data-key values) for each control. */
const KEY_TO_CONTROL = Object.freeze(/** @type {Record<string, ControlValue>} */ ({
    ArrowLeft: Control.LEFT,
    ArrowRight: Control.RIGHT,
    ArrowUp: Control.THRUST,
    ' ': Control.FIRE,
}));

/** Keys whose normal job (scrolling) is blocked while the game is open. */
const KEYS_TO_BLOCK = Object.freeze(new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ']));

/** Keys that press a focused button. The game leaves them to the button. */
const BUTTON_KEYS = Object.freeze(new Set([' ', 'Enter']));

/**
 * Keys that never count as "any key" for starting or restarting: closing,
 * moving focus, and modifiers pressed on their own.
 */
const NOT_ANY_KEY = Object.freeze(new Set(['Escape', 'Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock']));

/** Elements that already know what to do with Space and Enter. */
const INTERACTIVE_SELECTOR = 'button, a[href], input, select, textarea';

/**
 * @typedef {Readonly<{
 *   onKeyPressed: () => void,
 * }>} InputCallbacks
 */

export class InputController {
    /** The live control state the game reads each step. */
    #controls = /** @type {Controls} */ ({ left: false, right: false, thrust: false, fire: false });
    /** @type {Window} */
    #window;
    /** @type {HTMLElement[]} */
    #touchButtons;
    /** @type {InputCallbacks} */
    #callbacks;
    /** @type {AbortController | null} */
    #enabledListeners = null;

    /**
     * @param {Window} view  Where keyboard events are listened for.
     * @param {Iterable<HTMLElement>} touchButtons  Buttons with a data-key attribute.
     * @param {InputCallbacks} callbacks
     */
    constructor(view, touchButtons, callbacks) {
        this.#window = view;
        this.#touchButtons = [...touchButtons];
        this.#callbacks = callbacks;
    }

    /** @returns {Readonly<Controls>} */
    get controls() {
        return this.#controls;
    }

    /** Starts listening. Called when the game opens. */
    enable() {
        if (this.#enabledListeners) return;
        this.#enabledListeners = new AbortController();
        const signal = this.#enabledListeners.signal;

        this.#window.addEventListener('keydown', event => this.#onKeyDown(event), { signal });
        this.#window.addEventListener('keyup', event => this.#setKey(event.key, false), { signal });
        // A key let go while another window has focus never sends keyup,
        // so treat losing focus as letting go of everything. A hidden tab
        // (switching apps on a phone) doesn't always blur the window, so
        // that counts too.
        this.#window.addEventListener('blur', () => this.releaseAll(), { signal });
        const doc = this.#window.document;
        doc.addEventListener('visibilitychange', () => {
            if (doc.hidden) this.releaseAll();
        }, { signal });

        for (const button of this.#touchButtons) this.#listenToTouchButton(button, signal);
    }

    /** Stops listening and lets go of everything. Called when the game closes. */
    disable() {
        this.#enabledListeners?.abort();
        this.#enabledListeners = null;
        this.releaseAll();
    }

    /** Clears every held control, for example on a restart. */
    releaseAll() {
        this.#controls.left = false;
        this.#controls.right = false;
        this.#controls.thrust = false;
        this.#controls.fire = false;
        for (const button of this.#touchButtons) button.classList.remove('is-down');
    }

    dispose() {
        this.disable();
    }

    /** @param {KeyboardEvent} event */
    #onKeyDown(event) {
        if (BUTTON_KEYS.has(event.key) && InputController.#isOnInteractive(event)) return;
        if (KEYS_TO_BLOCK.has(event.key)) event.preventDefault();
        this.#setKey(event.key, true);
        // "Any key to restart": every other key counts too, once.
        if (!event.repeat && !NOT_ANY_KEY.has(event.key) && !KEY_TO_CONTROL[event.key]) {
            this.#callbacks.onKeyPressed();
        }
    }

    /**
     * Whether the key went to a button or link that should handle it itself.
     * The touch buttons are skipped: they exist to be the game's controls.
     * @param {KeyboardEvent} event
     * @returns {boolean}
     */
    static #isOnInteractive(event) {
        const target = event.target;
        if (!(target instanceof Element)) return false;
        const interactive = target.closest(INTERACTIVE_SELECTOR);
        return interactive !== null && !interactive.classList.contains('touch-btn');
    }

    /**
     * @param {string} key
     * @param {boolean} isDown
     */
    #setKey(key, isDown) {
        const control = KEY_TO_CONTROL[key];
        if (!control) return;
        this.#controls[control] = isDown;
        if (isDown) this.#callbacks.onKeyPressed();
    }

    /**
     * @param {HTMLElement} button
     * @param {AbortSignal} signal
     */
    #listenToTouchButton(button, signal) {
        const key = button.dataset.key ?? '';
        const press = (/** @type {Event} */ event) => {
            event.preventDefault();
            button.classList.add('is-down');
            this.#setKey(key, true);
        };
        const release = () => {
            button.classList.remove('is-down');
            this.#setKey(key, false);
        };
        button.addEventListener('pointerdown', press, { signal });
        button.addEventListener('pointerup', release, { signal });
        button.addEventListener('pointercancel', release, { signal });
        button.addEventListener('pointerleave', release, { signal });
        // A long press would otherwise open the browser's context menu.
        button.addEventListener('contextmenu', event => event.preventDefault(), { signal });
    }
}
