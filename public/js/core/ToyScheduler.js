// @ts-check
/**
 * Decides which toys are allowed to animate, and starts and stops them.
 *
 * A toy runs only while all of these hold:
 *   - it is chosen: on phones only one toy shows at a time, picked by the
 *     chooser; on larger screens every toy is "chosen"
 *   - its panel is actually laid out (a hidden panel has zero width)
 *   - its panel is on screen
 *   - the browser tab is visible
 *   - the visitor hasn't asked for reduced motion
 *   - the visitor hasn't pressed pause
 *
 * With reduced motion on, a toy that would otherwise be showing draws a
 * single still frame instead, so the panel is never blank. Pausing simply
 * stops the toys where they are; stop() leaves the last frame on screen.
 *
 * Ownership: the scheduler owns its observers and listeners and releases
 * them in dispose(). It does not own the toys. main.js created them, so
 * main.js disposes them.
 */
import { Toy } from './Toy.js';

/** @typedef {import('./ToyName.js').ToyNameValue} ToyNameValue */

/**
 * @typedef {Readonly<{
 *   phoneQuery: MediaQueryList,
 *   reducedMotionQuery: MediaQueryList,
 *   document: Document,
 *   initialChoice: ToyNameValue,
 * }>} ToySchedulerOptions
 */

/**
 * What the scheduler knows about one toy. The toy itself doesn't track
 * whether it is on screen; that is the scheduler's business.
 */
class ScheduledToy {
    /**
     * @param {ToyNameValue} name
     * @param {Toy} toy
     */
    constructor(name, toy) {
        /** @readonly */
        this.name = name;
        /** @readonly */
        this.toy = toy;
        /** Whether the panel overlaps the viewport. */
        this.isOnScreen = false;
        /** Whether we have called start() without a matching stop(). */
        this.isRunning = false;
    }
}

export class ToyScheduler {
    /** @type {MediaQueryList} */
    #phoneQuery;
    /** @type {MediaQueryList} */
    #reducedMotionQuery;
    /** @type {Document} */
    #document;
    /** @type {ToyNameValue} */
    #choice;

    /** @type {Map<HTMLElement, ScheduledToy>} */
    #byElement = new Map();
    /** @type {IntersectionObserver | null} */
    #intersectionObserver = null;
    /** @type {ResizeObserver | null} */
    #resizeObserver = null;
    #isPaused = false;
    #listeners = new AbortController();
    #isDisposed = false;

    /** @param {ToySchedulerOptions} options */
    constructor(options) {
        this.#phoneQuery = options.phoneQuery;
        this.#reducedMotionQuery = options.reducedMotionQuery;
        this.#document = options.document;
        this.#choice = options.initialChoice;

        // One observer of each kind watches every panel, rather than one
        // per toy. Both are missing only in very old browsers; then we
        // assume every panel is on screen and rely on window resize.
        const signal = this.#listeners.signal;
        if (typeof IntersectionObserver === 'function') {
            this.#intersectionObserver = new IntersectionObserver(entries => this.#onIntersection(entries));
        }
        if (typeof ResizeObserver === 'function') {
            this.#resizeObserver = new ResizeObserver(entries => this.#onResize(entries));
        } else {
            this.#document.defaultView?.addEventListener('resize', () => this.#resizeAll(), { signal });
        }

        const update = () => this.update();
        this.#document.addEventListener('visibilitychange', update, { signal });
        this.#phoneQuery.addEventListener('change', update, { signal });
        this.#reducedMotionQuery.addEventListener('change', update, { signal });
    }

    /**
     * Starts managing a toy. Its first resize happens straight away so it
     * has a correct canvas before its first frame.
     * @param {ToyNameValue} name
     * @param {Toy} toy
     */
    add(name, toy) {
        if (this.#isDisposed) return;
        const entry = new ScheduledToy(name, toy);
        this.#byElement.set(toy.element, entry);

        if (this.#intersectionObserver) this.#intersectionObserver.observe(toy.element);
        else entry.isOnScreen = true;
        this.#resizeObserver?.observe(toy.element);

        toy.resize();
        this.update();
    }

    /**
     * Records the phone chooser's pick. Only matters on phones; on larger
     * screens every toy can run.
     * @param {ToyNameValue} name
     */
    choose(name) {
        this.#choice = name;
        this.update();
    }

    /**
     * Stops a toy for good, for example after its WebGL context was lost
     * and didn't come back. The caller still owns the toy and disposes it.
     * @param {ToyNameValue} name
     */
    remove(name) {
        for (const [element, entry] of this.#byElement) {
            if (entry.name !== name) continue;
            if (entry.isRunning) entry.toy.stop();
            entry.isRunning = false;
            this.#intersectionObserver?.unobserve(element);
            this.#resizeObserver?.unobserve(element);
            this.#byElement.delete(element);
        }
    }

    /**
     * The pause button's state. Paused toys keep their last frame.
     * @param {boolean} isPaused
     */
    setPaused(isPaused) {
        this.#isPaused = isPaused;
        this.update();
    }

    /** @returns {boolean} */
    get isPaused() {
        return this.#isPaused;
    }

    /**
     * Whether a toy with this name is being managed and currently animating.
     * For tests and debugging; nothing on the page needs it.
     * @param {ToyNameValue} name
     * @returns {boolean}
     */
    isRunning(name) {
        for (const entry of this.#byElement.values()) {
            if (entry.name === name) return entry.isRunning;
        }
        return false;
    }

    /** Re-checks every toy and starts or stops it as needed. */
    update() {
        if (this.#isDisposed) return;
        const reducedMotion = this.#reducedMotionQuery.matches;
        const tabVisible = !this.#document.hidden;

        for (const entry of this.#byElement.values()) {
            const showing = this.#isChosen(entry.name) && entry.toy.element.offsetWidth > 0;
            const shouldRun = showing && entry.isOnScreen && tabVisible && !reducedMotion && !this.#isPaused;

            if (shouldRun && !entry.isRunning) {
                entry.isRunning = true;
                entry.toy.start();
            } else if (!shouldRun && entry.isRunning) {
                entry.isRunning = false;
                entry.toy.stop();
            }
            if (showing && reducedMotion) entry.toy.drawStill();
        }
    }

    /**
     * Stops every running toy and releases observers and listeners.
     * The toys themselves are left for their owner to dispose.
     */
    dispose() {
        if (this.#isDisposed) return;
        this.#isDisposed = true;
        this.#listeners.abort();
        this.#intersectionObserver?.disconnect();
        this.#resizeObserver?.disconnect();
        for (const entry of this.#byElement.values()) {
            if (entry.isRunning) entry.toy.stop();
            entry.isRunning = false;
        }
        this.#byElement.clear();
    }

    /**
     * @param {ToyNameValue} name
     * @returns {boolean}
     */
    #isChosen(name) {
        return this.#phoneQuery.matches ? this.#choice === name : true;
    }

    /** @param {IntersectionObserverEntry[]} entries */
    #onIntersection(entries) {
        for (const record of entries) {
            const entry = this.#byElement.get(/** @type {HTMLElement} */ (record.target));
            if (entry) entry.isOnScreen = record.isIntersecting;
        }
        this.update();
    }

    /**
     * A panel changed size. Resize its toy and, if it isn't animating,
     * redraw one frame so the stretched canvas doesn't sit there blank.
     * Hidden panels (zero width) are skipped; they resize when they appear.
     * @param {ResizeObserverEntry[]} entries
     */
    #onResize(entries) {
        for (const record of entries) {
            const entry = this.#byElement.get(/** @type {HTMLElement} */ (record.target));
            if (!entry || entry.toy.element.offsetWidth === 0) continue;
            entry.toy.resize();
            if (!entry.isRunning) entry.toy.drawStill();
        }
        this.update();
    }

    /** Fallback for browsers without ResizeObserver. */
    #resizeAll() {
        for (const entry of this.#byElement.values()) {
            if (entry.toy.element.offsetWidth > 0) entry.toy.resize();
        }
    }
}
