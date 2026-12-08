// @ts-check
/**
 * The Asteroids panel on the page: the "click to play" bar, opening into a
 * large window over a dimmed page, the close button, the score line, and
 * the animation loop while it's open.
 *
 * It ties the pieces together:
 *   AsteroidsGame     the rules and state
 *   GameRenderer      draws the state on the canvas
 *   InputController   keyboard and touch buttons into held controls
 *
 * The game never starts by itself. It runs only while open, and the keys
 * only belong to it while it's open. It isn't managed by ToyScheduler:
 * someone opened it on purpose, it covers the page so it's never off
 * screen, and it pauses itself when the tab is hidden.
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
 *   panel: HTMLElement,
 *   bar: HTMLElement,
 *   closeButton: HTMLElement,
 *   board: HTMLElement,
 *   canvas: HTMLCanvasElement,
 *   scrim: HTMLElement,
 *   score: HTMLElement,
 *   tip: HTMLElement,
 *   touchButtons: Iterable<HTMLElement>,
 * }>} GamePanelElements
 */

const PANEL_CONFIG = Object.freeze({
    /** Space kept between the canvas and the edge of its board, both sides together. */
    boardPaddingPx: 28,
    minWidthPx: 200,
    minHeightPx: 160,
    /** Wait for the open animation's layout before measuring the board. */
    layoutSettleMs: 20,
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
    /** @type {ReturnType<typeof setTimeout> | null} */
    #openTimer = null;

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
        this.#elements = elements;
        this.#document = doc;
        this.#game = new AsteroidsGame(palette.toys.length);
        this.#renderer = new GameRenderer(elements.canvas, palette);

        const view = doc.defaultView;
        if (!view) throw new Error('GamePanel needs a window.');
        this.#input = new InputController(view, elements.touchButtons, {
            onControlPressed: () => this.#onControlPressed(),
            onClose: () => this.close(),
        });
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

        this.#setPageClasses();
        this.#input.enable();
        this.#openTimer = setTimeout(() => {
            this.#openTimer = null;
            this.#newGame();
            this.#startLoop();
        }, PANEL_CONFIG.layoutSettleMs);
    }

    /** Closes the game window and gives the keys back to the page. */
    close() {
        if (!this.#isOpen) return;
        this.#isOpen = false;
        if (this.#openTimer !== null) clearTimeout(this.#openTimer);
        this.#openTimer = null;
        this.#input.disable();
        this.#stopLoop();
        this.#setPageClasses();
        this.#elements.panel.classList.remove('is-playing');
        this.#shownState = null;
        // Hand focus back to the bar, so keyboard users land where they started.
        this.#elements.bar.focus({ preventScroll: true });
    }

    dispose() {
        if (this.#isDisposed) return;
        this.close();
        this.#isDisposed = true;
        this.#listeners.abort();
        this.#input.dispose();
    }

    #listen() {
        const signal = this.#listeners.signal;
        const { bar, closeButton, scrim, board } = this.#elements;

        // Captured on the whole document, so we know how the bar was pressed
        // by the time its click handler runs.
        this.#document.addEventListener('pointerdown', event => {
            this.#lastPointerType = event.pointerType || 'mouse';
        }, { capture: true, signal });

        bar.addEventListener('click', () => this.open(), { signal });
        bar.addEventListener('keydown', event => {
            if (this.#isOpen || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            this.#lastPointerType = 'keyboard';
            this.open();
        }, { signal });
        closeButton.addEventListener('click', event => {
            // The close button sits inside the bar; don't let the bar reopen it.
            event.stopPropagation();
            this.close();
        }, { signal });
        scrim.addEventListener('click', () => this.close(), { signal });
        board.addEventListener('pointerdown', () => this.#playIfIdle(), { signal });

        this.#document.addEventListener('visibilitychange', () => {
            if (this.#document.hidden) this.#stopLoop();
            else if (this.#isOpen && this.#openTimer === null) this.#startLoop();
        }, { signal });
    }

    /** Keeps the CSS classes that show, hide and lock things in step with #isOpen. */
    #setPageClasses() {
        const { panel, scrim } = this.#elements;
        panel.classList.toggle('is-expanded', this.#isOpen);
        panel.classList.toggle('touch-mode', this.#isOpen && this.#isTouchMode);
        scrim.classList.toggle('visible', this.#isOpen);
        // Stops the page scrolling underneath while the game is open.
        this.#document.body.classList.toggle('is-game-open', this.#isOpen);
    }

    /** Sizes the canvas to the opened board and resets the game. */
    #newGame() {
        const bounds = this.#elements.board.getBoundingClientRect();
        const c = PANEL_CONFIG;
        const widthPx = Math.max(c.minWidthPx, Math.floor(bounds.width - c.boardPaddingPx));
        const heightPx = Math.max(c.minHeightPx, Math.floor(bounds.height - c.boardPaddingPx));
        this.#renderer.resize(widthPx, heightPx, this.#document.defaultView?.devicePixelRatio || 1);
        this.#input.releaseAll();
        this.#game.reset(widthPx, heightPx);
        this.#shownScore = -1;
        this.#syncStatus();
    }

    /** Any control pressed before play, or after game over, starts a game. */
    #onControlPressed() {
        this.#playIfIdle();
    }

    #playIfIdle() {
        if (!this.#isOpen || this.#openTimer !== null) return;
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
        const { panel, score, tip } = this.#elements;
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
            panel.classList.toggle('is-playing', game.state === GameState.PLAYING);
        }
    }
}
