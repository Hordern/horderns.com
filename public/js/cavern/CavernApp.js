// @ts-check
/**
 * The game page: owns the renderer, the loop, the input and the HUD, and
 * moves the player from level to level.
 *
 * - Levels play in order, carrying the score and lives forward. After the
 *   last one, or after a game over, the next key press starts again from
 *   the first level.
 * - In play-test mode (opened from the editor) there is one level, and it
 *   simply starts again.
 * - P or Escape pauses. Leaving the tab or window pauses too, and the
 *   loop stops completely while paused, so a background tab costs nothing.
 * - ` shows the loop's timing figures, for tuning.
 *
 * The board keeps the level's view shape and fits the space it has: the
 * width of the page, and no taller than most of the window, so a phone
 * held sideways still shows the whole board with the controls below it.
 */
import { CavernGame, GameState } from './CavernGame.js';
import { GameLoop } from './GameLoop.js';
import { InputController, Command } from './InputController.js';
import { Hud } from './Hud.js';

const APP_CONFIG = Object.freeze({
    /** The board's height is capped at this share of the window's height. */
    maxHeightShare: 0.8,
    /**
     * After a level ends or the game is over, key presses are ignored for
     * this long, so a held fire button doesn't skip the message.
     */
    messageHoldMs: 700,
});

/**
 * @typedef {{
 *   stage: HTMLElement,
 *   board: HTMLElement,
 *   touchButtons: Iterable<HTMLElement>,
 *   hud: import('./Hud.js').HudElements,
 * }} AppElements
 *
 * @typedef {{ playtest: boolean, showStats: boolean, touch: boolean }} AppOptions
 */

export class CavernApp {
    #el;
    #renderer;
    #levels;
    #options;
    #hud;
    #input;
    #loop;
    /** @type {CavernGame} */ #game;
    #levelIndex = 0;
    #paused = false;
    #statsVisible = false;
    #messageKey = '';
    #stateChangedAtMs = 0;
    /** @type {string} */ #lastState;
    #abort = new AbortController();
    #resizeObserver;

    /**
     * @param {AppElements} elements
     * @param {import('./CavernRenderer.js').CavernRenderer} renderer
     * @param {readonly Readonly<import('./Level.js').LevelData>[]} levels  at least one
     * @param {AppOptions} options
     */
    constructor(elements, renderer, levels, options) {
        this.#el = elements;
        this.#renderer = renderer;
        this.#levels = levels;
        this.#options = options;
        this.#hud = new Hud(elements.hud);
        this.#input = new InputController(elements.board, elements.touchButtons, command => this.#onCommand(command));
        this.#loop = new GameLoop({
            update: stepSec => this.#game.update(stepSec, this.#input.state),
            render: () => this.#render(),
            onStats: stats => this.#hud.writeStats(stats),
        });
        this.#game = this.#newGame(0);
        this.#lastState = this.#game.state;
        this.#statsVisible = options.showStats;
        this.#hud.showStats(this.#statsVisible);

        const signal = this.#abort.signal;
        elements.board.addEventListener('pointerdown', () => {
            elements.board.focus({ preventScroll: true });
            this.#onCommand(Command.ANY);
        }, { signal });
        document.addEventListener('visibilitychange', () => { if (document.hidden) this.#pauseIfPlaying(); }, { signal });
        window.addEventListener('blur', () => this.#pauseIfPlaying(), { signal });
        window.addEventListener('resize', () => this.#fit(), { signal });
        this.#resizeObserver = new ResizeObserver(() => this.#fit());
        this.#resizeObserver.observe(elements.stage);
    }

    start() {
        this.#fit();
        this.#loop.start();
    }

    /** Safe to call twice. */
    dispose() {
        this.#loop.dispose();
        this.#input.dispose();
        this.#abort.abort();
        this.#resizeObserver.disconnect();
        this.#renderer.dispose();
    }

    // ── Levels ───────────────────────────────────────────────────────

    /**
     * @param {number} index
     * @param {import('./CavernGame.js').Carry} [carry]
     */
    #newGame(index, carry) {
        this.#levelIndex = index;
        const level = this.#levels[index];
        const game = new CavernGame(level, carry);
        this.#game = game;
        this.#renderer.showLevel(game.terrain, game.entities, game.viewHeightUnits);
        this.#renderer.attachPools(game);
        this.#hud.setLevel(this.#options.playtest
            ? `Play test: ${level.name}`
            : `Level ${index + 1} of ${this.#levels.length}: ${level.name}`);
        this.#stateChangedAtMs = performance.now();
        this.#fit();
        return game;
    }

    /** @param {string} command */
    #onCommand(command) {
        if (command === Command.STATS) {
            this.#statsVisible = !this.#statsVisible;
            this.#hud.showStats(this.#statsVisible);
            return;
        }
        if (command === Command.PAUSE) {
            if (this.#paused) this.#setPaused(false);
            else this.#pauseIfPlaying();
            return;
        }
        if (this.#paused) { this.#setPaused(false); return; }

        const game = this.#game;
        const waited = performance.now() - this.#stateChangedAtMs >= APP_CONFIG.messageHoldMs;
        switch (game.state) {
            case GameState.READY:
                game.start();
                break;
            case GameState.LEVEL_DONE:
                if (!waited) return;
                if (this.#options.playtest) this.#newGame(this.#levelIndex);
                else if (this.#levelIndex + 1 < this.#levels.length) this.#newGame(this.#levelIndex + 1, game.carry);
                else this.#newGame(0);
                break;
            case GameState.GAME_OVER:
                if (!waited) return;
                this.#newGame(this.#options.playtest ? this.#levelIndex : 0);
                break;
        }
    }

    #pauseIfPlaying() {
        const state = this.#game.state;
        if (!this.#paused && (state === GameState.PLAYING || state === GameState.CRASHED)) this.#setPaused(true);
    }

    /** @param {boolean} paused */
    #setPaused(paused) {
        this.#paused = paused;
        this.#input.state.releaseAll();
        if (paused) {
            this.#loop.stop();
            this.#render();   // one last frame, to show the message
        } else {
            this.#loop.start();
        }
    }

    // ── Drawing ──────────────────────────────────────────────────────

    #render() {
        const game = this.#game;
        if (game.state !== this.#lastState) {
            this.#lastState = game.state;
            this.#stateChangedAtMs = performance.now();
        }
        this.#renderer.drawGame(game);
        this.#hud.update(game.score, game.lives, game.fuel / game.fuelMax);
        this.#updateMessage();
    }

    /** Only rebuilds the message text when the state behind it changes. */
    #updateMessage() {
        const game = this.#game;
        const key = `${game.state}|${this.#paused}`;
        if (key === this.#messageKey) return;
        this.#messageKey = key;

        const go = this.#options.touch ? 'Tap a button' : 'Press any key';
        const last = this.#levelIndex + 1 >= this.#levels.length;
        if (this.#paused) { this.#hud.showMessage('Paused', `${go} to carry on`); return; }
        switch (game.state) {
            case GameState.READY:
                this.#hud.showMessage(game.level.name, `${go} to start`);
                break;
            case GameState.LEVEL_DONE:
                if (this.#options.playtest) this.#hud.showMessage('Level complete', `${go} to fly it again`);
                else if (last) this.#hud.showMessage('You made it through every cave', `${go} to play again`);
                else this.#hud.showMessage('Level complete', `${go} for the next one`);
                break;
            case GameState.GAME_OVER:
                this.#hud.showMessage('Game over', `${go} to try again`);
                break;
            default:
                this.#hud.showMessage('', '');
        }
    }

    /**
     * Sizes the board to the space it has, keeping the level's shape.
     */
    #fit() {
        const view = this.#game.level.view;
        const width = this.#el.stage.clientWidth;
        if (width === 0) return;
        const aspect = view.heightUnits / view.widthUnits;
        let cssWidth = width;
        let cssHeight = width * aspect;
        const maxHeight = window.innerHeight * APP_CONFIG.maxHeightShare;
        if (cssHeight > maxHeight) {
            cssHeight = maxHeight;
            cssWidth = cssHeight / aspect;
        }
        this.#renderer.resize(Math.floor(cssWidth), Math.floor(cssHeight), view.heightUnits);
        if (!this.#loop.isRunning) this.#render();
    }
}
