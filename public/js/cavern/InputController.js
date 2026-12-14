// @ts-check
/**
 * Turns keys and touch buttons into an InputState for the rules, plus a
 * few one-off commands (pause, show the loop's figures).
 *
 * Keys are listened for on the game board only, so they control the game
 * only while it has focus: the arrows and Space scroll the page as usual
 * everywhere else, and a focused button keeps Space and Enter for itself.
 *
 * Touch buttons carry data-control="up|down|left|right|fire|bomb". Each
 * one holds its control while a finger is on it; pointer capture keeps
 * the press even if the finger slides off the button a little.
 *
 * When the window loses focus or the tab is hidden, everything is let go,
 * so the ship doesn't keep climbing after you switch away.
 */
import { InputState } from './InputState.js';

export const Command = Object.freeze({
    /** Any key or tap that isn't a held control: starts or continues the game. */
    ANY: 'any',
    PAUSE: 'pause',
    STATS: 'stats',
});

/** @typedef {'up' | 'down' | 'left' | 'right' | 'fire' | 'bomb'} Control */

/** @type {Readonly<Record<string, Control>>} */
const KEY_CONTROLS = Object.freeze({
    ArrowUp: 'up', KeyW: 'up',
    ArrowDown: 'down', KeyS: 'down',
    ArrowLeft: 'left', KeyA: 'left',
    ArrowRight: 'right', KeyD: 'right',
    Space: 'fire', KeyZ: 'fire', KeyJ: 'fire',
    KeyX: 'bomb', KeyB: 'bomb', KeyK: 'bomb',
});

/** @type {Readonly<Record<string, string>>} */
const KEY_COMMANDS = Object.freeze({
    KeyP: Command.PAUSE,
    Escape: Command.PAUSE,
    Backquote: Command.STATS,
});

const CONTROLS = new Set(Object.values(KEY_CONTROLS));

export class InputController {
    /** @readonly */ state = new InputState();
    #abort = new AbortController();
    #onCommand;

    /**
     * @param {HTMLElement} board  the focusable game board
     * @param {Iterable<HTMLElement>} touchButtons
     * @param {(command: string) => void} onCommand
     */
    constructor(board, touchButtons, onCommand) {
        this.#onCommand = onCommand;
        const signal = this.#abort.signal;

        board.addEventListener('keydown', event => this.#onKey(event, true), { signal });
        board.addEventListener('keyup', event => this.#onKey(event, false), { signal });
        board.addEventListener('blur', () => this.state.releaseAll(), { signal });
        window.addEventListener('blur', () => this.state.releaseAll(), { signal });
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.state.releaseAll();
        }, { signal });

        for (const button of touchButtons) this.#bindTouchButton(button, signal);
    }

    /** Safe to call twice. */
    dispose() {
        this.#abort.abort();
        this.state.releaseAll();
    }

    /**
     * @param {KeyboardEvent} event
     * @param {boolean} down
     */
    #onKey(event, down) {
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const control = KEY_CONTROLS[event.code];
        if (control) {
            event.preventDefault();   // no page scrolling while playing
            this.state[control] = down;
            if (down && !event.repeat) this.#onCommand(Command.ANY);
            return;
        }
        if (!down || event.repeat) return;
        const command = KEY_COMMANDS[event.code];
        if (command) {
            event.preventDefault();
            this.#onCommand(command);
        } else if (event.code !== 'Tab' && !event.key.startsWith('Shift')) {
            this.#onCommand(Command.ANY);
        }
    }

    /**
     * @param {HTMLElement} button
     * @param {AbortSignal} signal
     */
    #bindTouchButton(button, signal) {
        const control = /** @type {Control | undefined} */ (button.dataset.control);
        if (!control || !CONTROLS.has(control)) return;
        /** @param {boolean} down */
        const set = down => {
            this.state[control] = down;
            button.classList.toggle('is-held', down);
        };
        button.addEventListener('pointerdown', event => {
            event.preventDefault();
            try {
                button.setPointerCapture(event.pointerId);
            } catch {
                // Capture is a nicety (it keeps the press if the finger
                // slides off); without it the button still works.
            }
            set(true);
            this.#onCommand(Command.ANY);
        }, { signal });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            button.addEventListener(type, () => set(false), { signal });
        }
        // No long-press menu or text selection on a held button.
        button.addEventListener('contextmenu', event => event.preventDefault(), { signal });
    }
}
