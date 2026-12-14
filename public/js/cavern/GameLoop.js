// @ts-check
/**
 * The game loop: our own requestAnimationFrame loop with a fixed time
 * step. Pixi's own ticker is never started; this loop decides when the
 * rules run and when Pixi draws.
 *
 * How it works. Screens refresh at 60, 90, 120 or 144 times a second, and
 * frames are sometimes late. The rules always advance in the same small
 * step (LOOP_CONFIG.stepSec), so the game plays the same on every screen
 * and a bullet never moves far enough in one step to skip past a mine.
 * Each frame adds the real time that has passed to an "accumulator" and
 * runs as many whole steps as fit, then draws once. Whatever is left over
 * waits for the next frame.
 *
 * If the tab was asleep or a frame took far too long, the time owed is
 * capped (maxStepsPerFrame): the game slows down for a moment rather than
 * running hundreds of steps at once and freezing (the "spiral of death").
 *
 * Tuning by hand. Everything that matters is in LOOP_CONFIG, and the loop
 * measures itself: frames per second, how long the rules and the drawing
 * take per frame, and steps per frame. The page shows those figures when
 * you press the ` key (or open it with ?stats in the address).
 *
 * The frame callback is created once, in the constructor, so the loop
 * allocates nothing per frame.
 */

export const LOOP_CONFIG = Object.freeze({
    /** Seconds per rules step. 1/120 keeps fast bullets honest. */
    stepSec: 1 / 120,
    /** The most steps run in one frame before the game slows instead. */
    maxStepsPerFrame: 8,
    /** How often the measured figures are averaged and reported. */
    statsIntervalMs: 500,
});

/**
 * @typedef {{
 *   fps: number,
 *   updateMs: number,
 *   renderMs: number,
 *   frameMs: number,
 *   stepsPerFrame: number,
 *   droppedMs: number,
 * }} LoopStats
 * Averages over the last report interval. updateMs and renderMs are per
 * frame; droppedMs is time thrown away by the maxStepsPerFrame cap.
 */

/**
 * @typedef {{
 *   update: (stepSec: number) => void,
 *   render: () => void,
 *   onStats?: (stats: Readonly<LoopStats>) => void,
 * }} LoopCallbacks
 */

export class GameLoop {
    #callbacks;
    #config;
    /** @type {(nowMs: number) => void} */ #frame;
    #frameId = 0;
    #running = false;
    #lastMs = -1;
    #accumulatorSec = 0;

    // Running totals for the stats, reset each report.
    #statFrames = 0;
    #statSteps = 0;
    #statUpdateMs = 0;
    #statRenderMs = 0;
    #statDroppedMs = 0;
    #statStartMs = 0;
    /** One object, refilled each report, so reporting allocates nothing. */
    #stats = { fps: 0, updateMs: 0, renderMs: 0, frameMs: 0, stepsPerFrame: 0, droppedMs: 0 };

    /**
     * @param {LoopCallbacks} callbacks
     * @param {typeof LOOP_CONFIG} [config]
     */
    constructor(callbacks, config = LOOP_CONFIG) {
        this.#callbacks = callbacks;
        this.#config = config;
        this.#frame = nowMs => this.#onFrame(nowMs);
    }

    get isRunning() { return this.#running; }

    start() {
        if (this.#running) return;
        this.#running = true;
        // The first frame only sets the clock; time spent stopped isn't owed.
        this.#lastMs = -1;
        this.#accumulatorSec = 0;
        this.#statStartMs = performance.now();
        this.#frameId = requestAnimationFrame(this.#frame);
    }

    stop() {
        this.#running = false;
        cancelAnimationFrame(this.#frameId);
        this.#frameId = 0;
    }

    /** Safe to call twice. */
    dispose() {
        this.stop();
    }

    /** @param {number} nowMs */
    #onFrame(nowMs) {
        if (!this.#running) return;
        this.#frameId = requestAnimationFrame(this.#frame);

        if (this.#lastMs < 0) { this.#lastMs = nowMs; return; }
        const config = this.#config;
        this.#accumulatorSec += (nowMs - this.#lastMs) / 1000;
        this.#lastMs = nowMs;

        const updateStart = performance.now();
        let steps = 0;
        while (this.#accumulatorSec >= config.stepSec && steps < config.maxStepsPerFrame) {
            this.#callbacks.update(config.stepSec);
            this.#accumulatorSec -= config.stepSec;
            steps++;
        }
        if (this.#accumulatorSec >= config.stepSec) {
            // Behind by more than the cap allows: let the time go.
            this.#statDroppedMs += this.#accumulatorSec * 1000;
            this.#accumulatorSec = 0;
        }
        const renderStart = performance.now();
        this.#callbacks.render();
        const renderEnd = performance.now();

        this.#statFrames++;
        this.#statSteps += steps;
        this.#statUpdateMs += renderStart - updateStart;
        this.#statRenderMs += renderEnd - renderStart;
        if (renderEnd - this.#statStartMs >= config.statsIntervalMs) this.#report(renderEnd);
    }

    /** @param {number} nowMs */
    #report(nowMs) {
        const frames = this.#statFrames || 1;
        const elapsedMs = nowMs - this.#statStartMs;
        const stats = this.#stats;
        stats.fps = (this.#statFrames * 1000) / elapsedMs;
        stats.frameMs = elapsedMs / frames;
        stats.updateMs = this.#statUpdateMs / frames;
        stats.renderMs = this.#statRenderMs / frames;
        stats.stepsPerFrame = this.#statSteps / frames;
        stats.droppedMs = this.#statDroppedMs;
        this.#callbacks.onStats?.(stats);

        this.#statFrames = this.#statSteps = 0;
        this.#statUpdateMs = this.#statRenderMs = this.#statDroppedMs = 0;
        this.#statStartMs = nowMs;
    }
}
