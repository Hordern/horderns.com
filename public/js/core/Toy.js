// @ts-check
/**
 * The interface every toy on the homepage implements, written as an
 * abstract base class. ToyScheduler only ever talks to a Toy, so it doesn't
 * know or care whether it is driving a flock of boids or a game.
 *
 * The contract:
 *   start()      begin animating. Calling it while running does nothing.
 *   stop()       stop animating, keeping the current frame on screen.
 *   resize()     re-measure the toy's element and size the canvas to match.
 *   drawStill()  draw one frame without animating (reduced motion, or a
 *                resize while stopped).
 *   dispose()    stop and let go of everything: animation frames, listeners,
 *                observers. Safe to call more than once.
 *
 * Subclasses must override all five. The base versions throw, so a missing
 * one shows up the first time it is called rather than as a silent no-op.
 */
export class Toy {
    /** @type {HTMLElement} */
    #element;

    /**
     * @param {HTMLElement} element  The panel the toy lives in. The scheduler
     *   watches it to know whether the toy is on screen and how big it is.
     */
    constructor(element) {
        if (new.target === Toy) {
            throw new TypeError('Toy is abstract: extend it instead of creating one directly.');
        }
        this.#element = element;
    }

    /** @returns {HTMLElement} */
    get element() {
        return this.#element;
    }

    /** @returns {void} */
    start() {
        throw this.#notImplemented('start');
    }

    /** @returns {void} */
    stop() {
        throw this.#notImplemented('stop');
    }

    /** @returns {void} */
    resize() {
        throw this.#notImplemented('resize');
    }

    /** @returns {void} */
    drawStill() {
        throw this.#notImplemented('drawStill');
    }

    /** @returns {void} */
    dispose() {
        throw this.#notImplemented('dispose');
    }

    /**
     * @param {string} method
     * @returns {Error}
     */
    #notImplemented(method) {
        return new Error(`${this.constructor.name} must override ${method}().`);
    }
}
