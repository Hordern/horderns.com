// @ts-check
/**
 * Asteroids on the page: the "click to play" button, the game window it
 * opens, the close button, the score line, and the animation loop while
 * the window is open.
 *
 * It ties the pieces together:
 *   AsteroidsGame     the rules and state
 *   GameRenderer      draws the state on the canvas
 *   InputController   keyboard and touch buttons into held controls
 *
 * The window is a native <dialog> opened with showModal(). That gives the
 * accessibility for free: it is announced as a dialog with a name, the
 * rest of the page becomes inert (no clicking, tabbing or reading behind
 * it), and Escape closes it. Focus goes to the game board on open and back
 * to the play button on close. Clicking the dimmed page around it closes
 * it too.
 *
 * The game never starts by itself. It runs only while open, and the keys
 * only belong to it while it's open. It isn't managed by ToyScheduler:
 * someone opened it on purpose, it covers the page so it's never off
 * screen, and it pauses itself when the tab is hidden.
 *
 * Resizing the window or rotating a phone mid-game resizes the board and
 * the game in place, keeping the score and the game in progress.
 *
 * Touch mode: if the game was opened with a finger or pen (or the device
 * only has a coarse pointer), it shows on-screen buttons and touch-worded
 * instructions instead of keyboard ones.
 */
import { AsteroidsGame, GameState } from './AsteroidsGame.js';
import { GameRenderer } from './GameRenderer.js';
import { InputController } from './InputController.js';

/** @typedef {import('../../core/palette.js').Palette} Palette */
/** @typedef {import('./AsteroidsGame.js').GameStateValue} GameStateValue */

/**
 * @typedef {Readonly<{
 *   playButton: HTMLButtonElement,
 *   dialog: HTMLDialogElement,
 *   closeButton: HTMLButtonElement,
 *   board: HTMLElement,
 *   canvas: HTMLCanvasElement,
 *   score: HTMLElement,
 *   tip: HTMLElement,
 *   touchButtons: Iterable<HTMLElement>,
 * }>} GamePanelElements
 */

const PANEL_CONFIG = Object.freeze({
    /** Space kept between the canvas and the edge of its board, both sides together. */
    boardPaddingPx: 28,
    /** Floors for a tiny board. Low, because a phone on its side leaves a board
        only about 150px tall, and a floor above the real size would squash
        the drawing to fit. */
    minWidthPx: 160,
    minHeightPx: 100,
    maxStepSec: 0.05,
    firstStepSec: 1 / 60,
    /** Devices whose only pointer is a finger get touch mode even from a keyboard-ish open. */
    coarsePointerQuery: '(hover: none) and (pointer: coarse)',
});

/** What the line under the board says in each state. */
const TIPS = Object.freeze({
    keyboard: Object.freeze({
        [GameState.WAITING]: '← ↑ →  space to play',
        [GameState.PLAYING]: '',
        [GameState.DEAD]: 'any key to restart',
    }),
    touch: Object.freeze({
        [GameState.WAITING]: 'tap to play',
        [GameState.PLAYING]: '',
        [GameState.DEAD]: 'tap to restart',
    }),
});

export class GamePanel {
    /** @type {GamePanelElements} */
    #elements;
    /** @type {Document} */
    #document;
    #game;
    #renderer;
    #input;

    #isOpen = false;
    #isTouchMode = false;
    /** The kind of pointer that last pressed anything on the page. */
    #lastPointerType = 'mouse';
    /** @type {number | null} */
    #frameId = null;
    #lastFrameMs = 0;
    /** The board size the game was last given, to skip resizes that change nothing. */
    #boardWidthPx = 0;
    #boardHeightPx = 0;
    /** @type {ResizeObserver | null} */
    #resizeObserver = null;

    /** @type {GameStateValue | null} What the status line last showed, to update it only on change. */
    #shownState = null;
    #shownScore = 0;

    #listeners = new AbortController();
    #isDisposed = false;

    /**
     * @param {GamePanelElements} elements
     * @param {Palette} palette
     * @param {Document} doc
     */
    constructor(elements, palette, doc) {
        if (typeof elements.dialog.showModal !== 'function') {
            throw new Error('GamePanel needs <dialog> support.');
        }
        this.#elements = elements;
        this.#document = doc;
        this.#game = new AsteroidsGame(palette.toys.length);
        this.#renderer = new GameRenderer(elements.canvas, palette);

        const view = doc.defaultView;
        if (!view) throw new Error('GamePanel needs a window.');
        this.#input = new InputController(view, elements.touchButtons, {
            onKeyPressed: () => this.#playIfIdle(),
        });
        if (typeof ResizeObserver === 'function') {
            this.#resizeObserver = new ResizeObserver(() => this.#fitBoard());
        }
        this.#listen();
    }

    /** Opens the game window and sets up a fresh game behind the instructions. */
    open() {
        if (this.#isDisposed || this.#isOpen) return;
        const view = this.#document.defaultView;
        this.#isOpen = true;
        this.#isTouchMode = this.#lastPointerType === 'touch'
            || this.#lastPointerType === 'pen'
            || Boolean(view?.matchMedia(PANEL_CONFIG.coarsePointerQuery).matches);

        const { dialog, board } = this.#elements;
        dialog.classList.toggle('touch-mode', this.#isTouchMode);
        // Stops the page scrolling underneath while the game is open; a
        // modal dialog blocks clicks behind it but not the scroll wheel.
        this.#document.body.classList.add('is-game-open');
        dialog.showModal();
        board.focus({ preventScroll: true });

        // showModal() lays the dialog out straight away, so the board can
        // be measured now.
        this.#newGame();
        this.#input.enable();
        this.#resizeObserver?.observe(board);
        this.#startLoop();
    }

    /** Closes the game window. The dialog's close event does the tidying up. */
    close() {
        const { dialog } = this.#elements;
        if (dialog.open) dialog.close();
        else this.#onClosed();
    }

    dispose() {
        if (this.#isDisposed) return;
        this.close();
        this.#isDisposed = true;
        this.#listeners.abort();
        this.#resizeObserver?.disconnect();
        this.#input.dispose();
    }

    #listen() {
        const signal = this.#listeners.signal;
        const { playButton, closeButton, dialog, board } = this.#elements;

        // Captured on the whole document, so we know how the button was
        // pressed by the time its click handler runs.
        this.#document.addEventListener('pointerdown', event => {
            this.#lastPointerType = event.pointerType || 'mouse';
        }, { capture: true, signal });

        playButton.addEventListener('click', event => {
            // A click with no pointer behind it (detail 0) came from Enter or Space.
            if (event.detail === 0) this.#lastPointerType = 'keyboard';
            this.open();
        }, { signal });
        closeButton.addEventListener('click', () => this.close(), { signal });

        // Fires however the dialog closed: our close(), Escape, or the browser.
        dialog.addEventListener('close', () => this.#onClosed(), { signal });

        // A click on the ::backdrop is reported on the dialog itself, so a
        // click that lands on the dialog but outside its box closes it.
        dialog.addEventListener('click', event => {
            if (event.target !== dialog) return;
            const box = dialog.getBoundingClientRect();
            const inside = event.clientX >= box.left && event.clientX <= box.right
                && event.clientY >= box.top && event.clientY <= box.bottom;
            if (!inside) this.close();
        }, { signal });

        board.addEventListener('pointerdown', () => this.#playIfIdle(), { signal });

        this.#document.addEventListener('visibilitychange', () => {
            if (this.#document.hidden) this.#stopLoop();
            else if (this.#isOpen) this.#startLoop();
        }, { signal });
    }

    /** Puts everything back once the dialog has closed. Safe to call twice. */
    #onClosed() {
        if (!this.#isOpen) return;
        this.#isOpen = false;
        this.#input.disable();
        this.#resizeObserver?.unobserve(this.#elements.board);
        this.#stopLoop();
        this.#document.body.classList.remove('is-game-open');
        this.#elements.dialog.classList.remove('is-playing', 'touch-mode');
        this.#shownState = null;
        // Hand focus back to the play button, so keyboard users land where they started.
        this.#elements.playButton.focus({ preventScroll: true });
    }

    /**
     * Measures the board, in CSS pixels, minus its padding.
     * @returns {{ widthPx: number, heightPx: number }}
     */
    #measureBoard() {
        const bounds = this.#elements.board.getBoundingClientRect();
        const c = PANEL_CONFIG;
        return {
            widthPx: Math.max(c.minWidthPx, Math.floor(bounds.width - c.boardPaddingPx)),
            heightPx: Math.max(c.minHeightPx, Math.floor(bounds.height - c.boardPaddingPx)),
        };
    }

    /** Sizes the canvas to the opened board and resets the game. */
    #newGame() {
        const { widthPx, heightPx } = this.#measureBoard();
        this.#sizeCanvas(widthPx, heightPx);
        this.#input.releaseAll();
        this.#game.reset(widthPx, heightPx);
        this.#shownScore = -1;
        this.#syncStatus();
    }

    /**
     * The board changed size mid-game (window resized, phone rotated).
     * The game keeps going in the new space; see AsteroidsGame.resize().
     */
    #fitBoard() {
        if (!this.#isOpen) return;
        const { widthPx, heightPx } = this.#measureBoard();
        if (widthPx === this.#boardWidthPx && heightPx === this.#boardHeightPx) return;
        this.#sizeCanvas(widthPx, heightPx);
        this.#game.resize(widthPx, heightPx);
        // Resizing a canvas clears it; redraw now rather than waiting for a
        // frame that won't come while the tab is hidden.
        this.#renderer.render(this.#game, performance.now(), this.#isTouchMode);
    }

    /**
     * @param {number} widthPx
     * @param {number} heightPx
     */
    #sizeCanvas(widthPx, heightPx) {
        this.#boardWidthPx = widthPx;
        this.#boardHeightPx = heightPx;
        this.#renderer.resize(widthPx, heightPx, this.#document.defaultView?.devicePixelRatio || 1);
    }

    /** A key or tap before play, or after game over, starts a game. */
    #playIfIdle() {
        if (!this.#isOpen) return;
        const state = this.#game.state;
        if (state === GameState.WAITING) {
            this.#game.play();
        } else if (state === GameState.DEAD) {
            // A fresh game starts with nothing held, so the key that
            // restarted it doesn't also fire or thrust.
            this.#input.releaseAll();
            this.#game.play();
            this.#shownScore = -1;
        }
        this.#syncStatus();
    }

    #startLoop() {
        if (this.#frameId !== null) return;
        this.#lastFrameMs = 0;
        this.#frameId = requestAnimationFrame(this.#onFrame);
    }

    #stopLoop() {
        if (this.#frameId === null) return;
        cancelAnimationFrame(this.#frameId);
        this.#frameId = null;
    }

    /** @param {number} nowMs */
    #onFrame = nowMs => {
        this.#frameId = requestAnimationFrame(this.#onFrame);
        const c = PANEL_CONFIG;
        const stepSec = this.#lastFrameMs ? Math.min((nowMs - this.#lastFrameMs) / 1000, c.maxStepSec) : c.firstStepSec;
        this.#lastFrameMs = nowMs;

        const stateBefore = this.#game.state;
        this.#game.update(stepSec, this.#input.controls);
        if (stateBefore === GameState.PLAYING && this.#game.state === GameState.DEAD) this.#input.releaseAll();

        this.#renderer.render(this.#game, nowMs, this.#isTouchMode);
        this.#syncStatus();
    };

    /**
     * Updates the score and tip line under the board, and the is-playing
     * class that shows the touch buttons. Only touches the DOM when
     * something actually changed.
     */
    #syncStatus() {
        const { dialog, score, tip } = this.#elements;
        const game = this.#game;

        if (game.score !== this.#shownScore) {
            this.#shownScore = game.score;
            score.textContent = game.score === 0
                ? 'score: 0'
                : `score: ${game.score}  ·  best: ${game.highScore}`;
        }
        if (game.state !== this.#shownState) {
            this.#shownState = game.state;
            tip.textContent = (this.#isTouchMode ? TIPS.touch : TIPS.keyboard)[game.state];
            dialog.classList.toggle('is-playing', game.state === GameState.PLAYING);
        }
    }
}
