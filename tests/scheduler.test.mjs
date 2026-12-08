// Tests for ToyScheduler's start and stop rules. The browser pieces it
// depends on (media queries, the document, IntersectionObserver) are
// replaced by small fakes, so each rule can be switched on and off by hand.
// Run with: node --test tests/
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Toy } from '../public/js/core/Toy.js';
import { ToyScheduler } from '../public/js/core/ToyScheduler.js';
import { ToyName } from '../public/js/core/ToyName.js';

/** Something with listeners that a test can fire by hand. */
class FakeEvents {
    /** @type {Map<string, Function[]>} */
    #listeners = new Map();
    addEventListener(type, listener, options) {
        const list = this.#listeners.get(type) ?? [];
        list.push(listener);
        this.#listeners.set(type, list);
        options?.signal?.addEventListener('abort', () => {
            this.#listeners.set(type, (this.#listeners.get(type) ?? []).filter(l => l !== listener));
        });
    }
    fire(type) {
        for (const listener of this.#listeners.get(type) ?? []) listener();
    }
}

class FakeMediaQuery extends FakeEvents {
    constructor(matches = false) { super(); this.matches = matches; }
    set(matches) { this.matches = matches; this.fire('change'); }
}

class FakeDocument extends FakeEvents {
    hidden = false;
    defaultView = null;
    setHidden(hidden) { this.hidden = hidden; this.fire('visibilitychange'); }
}

/** A toy that only counts what the scheduler asks of it. */
class CountingToy extends Toy {
    constructor(widthPx = 300) {
        super(/** @type {any} */ ({ offsetWidth: widthPx }));
        this.starts = 0;
        this.stops = 0;
        this.stills = 0;
        this.resizes = 0;
        this.running = false;
    }
    start() { this.starts++; this.running = true; }
    stop() { this.stops++; this.running = false; }
    resize() { this.resizes++; }
    drawStill() { this.stills++; }
    dispose() {}
}

/** A stand-in IntersectionObserver that lets a test say what's on screen. */
class FakeIntersectionObserver {
    static last = null;
    constructor(callback) { this.callback = callback; this.observed = new Set(); FakeIntersectionObserver.last = this; }
    observe(element) { this.observed.add(element); }
    unobserve(element) { this.observed.delete(element); }
    disconnect() { this.observed.clear(); }
    show(element, isIntersecting) { this.callback([{ target: element, isIntersecting }]); }
}

function setup({ phone = false, reducedMotion = false, choice = ToyName.BOIDS } = {}) {
    const phoneQuery = new FakeMediaQuery(phone);
    const reducedMotionQuery = new FakeMediaQuery(reducedMotion);
    const document = new FakeDocument();
    const scheduler = new ToyScheduler({
        phoneQuery: /** @type {any} */ (phoneQuery),
        reducedMotionQuery: /** @type {any} */ (reducedMotionQuery),
        document: /** @type {any} */ (document),
        initialChoice: choice,
    });
    const lines = new CountingToy();
    const boids = new CountingToy();
    scheduler.add(ToyName.LINES, lines);
    scheduler.add(ToyName.BOIDS, boids);
    return { scheduler, phoneQuery, reducedMotionQuery, document, lines, boids };
}

afterEach(() => {
    delete globalThis.IntersectionObserver;
});

test('on a large screen every toy runs, and each is sized before its first frame', () => {
    const { lines, boids, scheduler } = setup();
    assert.equal(lines.running, true);
    assert.equal(boids.running, true);
    assert.equal(lines.resizes, 1);
    assert.equal(scheduler.isRunning(ToyName.BOIDS), true);
});

test('start and stop are only called on a change, never twice in a row', () => {
    const { scheduler, lines } = setup();
    scheduler.update();
    scheduler.update();
    assert.equal(lines.starts, 1);
    assert.equal(lines.stops, 0);
});

test('a hidden tab stops everything, and showing it again restarts', () => {
    const { document, lines, boids } = setup();
    document.setHidden(true);
    assert.equal(lines.running, false);
    assert.equal(boids.running, false);
    document.setHidden(false);
    assert.equal(lines.running, true);
    assert.equal(boids.running, true);
});

test('on a phone only the chosen toy runs', () => {
    const { scheduler, phoneQuery, lines, boids } = setup({ phone: true, choice: ToyName.BOIDS });
    assert.equal(boids.running, true);
    assert.equal(lines.running, false);
    scheduler.choose(ToyName.LINES);
    assert.equal(boids.running, false);
    assert.equal(lines.running, true);
    scheduler.choose(ToyName.ASTEROIDS);
    assert.equal(lines.running, false, 'Asteroids is chosen: neither panel toy runs');
    phoneQuery.set(false);
    assert.equal(lines.running && boids.running, true, 'back to a large screen, both run');
});

test('a panel with no width (hidden by CSS) does not run', () => {
    const phoneQuery = new FakeMediaQuery(false);
    const scheduler = new ToyScheduler({
        phoneQuery: /** @type {any} */ (phoneQuery),
        reducedMotionQuery: /** @type {any} */ (new FakeMediaQuery(false)),
        document: /** @type {any} */ (new FakeDocument()),
        initialChoice: ToyName.BOIDS,
    });
    const hidden = new CountingToy(0);
    scheduler.add(ToyName.LINES, hidden);
    assert.equal(hidden.running, false);
});

test('a panel scrolled off screen stops, and starts again when it comes back', () => {
    globalThis.IntersectionObserver = FakeIntersectionObserver;
    const { lines, boids } = setup();
    const observer = FakeIntersectionObserver.last;
    assert.equal(lines.running, false, 'nothing is known to be on screen yet');
    observer.show(lines.element, true);
    observer.show(boids.element, true);
    assert.equal(lines.running && boids.running, true);
    observer.show(lines.element, false);
    assert.equal(lines.running, false);
    assert.equal(boids.running, true);
});

test('reduced motion shows a still frame instead of animating', () => {
    const { lines, boids, reducedMotionQuery } = setup({ reducedMotion: true });
    assert.equal(lines.starts, 0);
    assert.equal(boids.starts, 0);
    assert.ok(lines.stills > 0 && boids.stills > 0, 'each panel still gets a frame');

    reducedMotionQuery.set(false);
    assert.equal(lines.running, true, 'turning it off lets them move again');
    reducedMotionQuery.set(true);
    assert.equal(lines.running, false, 'turning it on mid-way stops them');
});

test('pause stops the toys where they are, and play starts them again', () => {
    const { scheduler, lines, boids } = setup();
    scheduler.setPaused(true);
    assert.equal(scheduler.isPaused, true);
    assert.equal(lines.running, false);
    assert.equal(boids.running, false);
    scheduler.setPaused(false);
    assert.equal(lines.running && boids.running, true);
});

test('pause still respects everything else: a hidden tab stays stopped after play', () => {
    const { scheduler, document, lines } = setup();
    scheduler.setPaused(true);
    document.setHidden(true);
    scheduler.setPaused(false);
    assert.equal(lines.running, false);
    document.setHidden(false);
    assert.equal(lines.running, true);
});

test('with reduced motion on, play never starts animation and the still frame stays', () => {
    const { scheduler, lines } = setup({ reducedMotion: true });
    const stills = lines.stills;
    scheduler.setPaused(true);
    scheduler.setPaused(false);
    assert.equal(lines.starts, 0);
    assert.ok(lines.stills > stills, 'the still frame is redrawn, not cleared');
});

test('remove() stops a toy for good', () => {
    const { scheduler, document, lines, boids } = setup();
    scheduler.remove(ToyName.LINES);
    assert.equal(lines.running, false);
    assert.equal(scheduler.isRunning(ToyName.LINES), false);
    document.setHidden(true);
    document.setHidden(false);
    assert.equal(lines.running, false, 'never restarted');
    assert.equal(boids.running, true);
});

test('dispose() stops everything and ignores later changes', () => {
    const { scheduler, document, lines, boids } = setup();
    scheduler.dispose();
    scheduler.dispose();
    assert.equal(lines.running || boids.running, false);
    document.setHidden(false);
    scheduler.update();
    assert.equal(lines.running || boids.running, false);
});

test('Toy is abstract, and a subclass that forgets a method fails loudly', () => {
    assert.throws(() => new Toy(/** @type {any} */ ({})), TypeError);
    class Lazy extends Toy {}
    assert.throws(() => new Lazy(/** @type {any} */ ({})).start(), /must override start/);
});
