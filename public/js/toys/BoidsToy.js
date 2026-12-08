// @ts-check
/**
 * Boids: a flock of little triangles that scatters from the mouse or a finger.
 *
 * Each boid follows Craig Reynolds' three flocking rules, looking only at
 * neighbours within a fixed radius:
 *   separation  steer away from boids that are too close
 *   alignment   turn towards the average heading of nearby boids
 *   cohesion    drift towards the average position of nearby boids
 *
 * On top of that, each boid wanders a little so the flock never settles
 * into a straight line, and the pointer pushes boids away. Moving the
 * pointer quickly "excites" the flock: the push gets stronger and the speed
 * limit goes up, so a flick sends them flying and they calm down after.
 *
 * The panel wraps around like an old arcade screen: fly off one edge and
 * you come back on the opposite one.
 *
 * Units: positions in CSS pixels, velocities in px/s, accelerations in
 * px/s². The original version stepped once per frame and was tuned on a
 * 60 Hz screen; the numbers below are those values converted, so it feels
 * the same at 60 Hz and keeps the same speed on faster screens.
 */
import { Toy } from '../core/Toy.js';
import { Vec2 } from '../core/Vec2.js';
import { randomAngleRad, randomBetween, randomSigned } from '../core/random.js';

/** @typedef {import('../core/palette.js').Palette} Palette */

const BOIDS_CONFIG = Object.freeze({
    /** One boid per this many square pixels of panel... */
    areaPerBoidPx2: 2400,
    /** ...but never fewer or more than this. */
    minCount: 35,
    maxCount: 90,

    initialSpeedMinPxPerSec: 12,
    initialSpeedMaxPxPerSec: 42,

    separationRadiusPx: 32,
    alignmentRadiusPx: 90,
    cohesionRadiusPx: 90,
    pointerRadiusPx: 140,

    /** Push away from crowded neighbours. */
    separationPxPerSec2: 1980,
    /** How quickly a boid matches its neighbours' average velocity. */
    alignmentRatePerSec: 1.7,
    /** Pull towards neighbours' centre, per pixel of distance from it. */
    cohesionPerSec2: 1.44,

    /** Pointer push at the edge of its radius when calm, and extra when excited. */
    pointerPushPxPerSec2: 2880,
    pointerPushExcitedPxPerSec2: 9000,

    /** The wander heading takes a random walk at up to this rate. */
    wanderTurnRadPerSec: 3.6,
    wanderPxPerSec2: 28.8,

    /** Speed limits when calm, and how much excitement raises them. */
    maxSpeedPxPerSec: 45,
    maxSpeedExcitedPxPerSec: 144,
    minSpeedPxPerSec: 10.8,
    minSpeedExcitedPxPerSec: 15,
    /** Below this a boid counts as stopped and gets a fresh heading. */
    stoppedSpeedPxPerSec: 0.06,
    /** Over the limit, speed eases back down rather than being clamped. */
    overSpeedEaseRatePerSec: 4.35,

    /** Pointer movement between two events counts up to this many pixels... */
    pointerJumpCapPx: 40,
    /** ...and this much movement means fully excited. */
    pointerJumpForFullExcitementPx: 22,
    /** Excitement fades by this rate once the pointer stops. */
    excitementDecayRatePerSec: 7.67,
    /** Close to the pointer, a boid is at least this fraction excited. */
    nearPointerExcitement: 0.9,

    /** Triangle shape, in pixels before scaling, pointing along +x. */
    noseLengthPx: 10,
    tailBackPx: 6,
    tailHalfWidthPx: 4.5,
    /** Faster boids are drawn bigger and more opaque. */
    minScale: 0.7,
    extraScaleAtSpeed: 0.5,
    minAlpha: 0.35,
    extraAlphaAtSpeed: 0.55,
    /** Speed at which the size and opacity boosts are full. */
    fullBoostSpeedPxPerSec: 120,

    /** Drawing above 2x costs fill rate for no visible gain, as in the lines. */
    maxPixelRatio: 2,

    /** Longest step we simulate; a background tab can return a huge gap. */
    maxStepSec: 0.05,
    /** Step used for the first frame, when there is no previous time. */
    firstStepSec: 1 / 60,
});

/** One member of the flock. Plain data; BoidsToy does the thinking. */
class Boid {
    /**
     * @param {number} x
     * @param {number} y
     * @param {number} speedPxPerSec
     * @param {string} colour
     */
    constructor(x, y, speedPxPerSec, colour) {
        const heading = randomAngleRad();
        /** Position in CSS pixels. */
        this.position = new Vec2(x, y);
        /** Velocity in px/s. */
        this.velocity = new Vec2().setFromAngle(heading, speedPxPerSec);
        /** @readonly */
        this.colour = colour;
        /** The direction this boid is idly drifting, which slowly wanders. */
        this.wanderAngleRad = randomAngleRad();
    }
}

export class BoidsToy extends Toy {
    /** @type {HTMLCanvasElement} */
    #canvas;
    /** @type {CanvasRenderingContext2D} */
    #context;
    /** @type {Palette} */
    #palette;

    /** @type {Boid[]} */
    #boids = [];
    #widthPx = 0;
    #heightPx = 0;
    #pixelRatio = 1;

    /** @type {number | null} */
    #frameId = null;
    #lastFrameMs = 0;

    #pointer = new Vec2();
    #hasPointer = false;
    /** Last pointer position, to measure how far it jumped. */
    #previousPointer = new Vec2();
    #hasPreviousPointer = false;
    /** Recent pointer jump in pixels, fading over time. */
    #pointerJumpPx = 0;

    // Scratch vectors reused every frame, so the loop allocates nothing.
    #separation = new Vec2();
    #alignment = new Vec2();
    #cohesion = new Vec2();
    #away = new Vec2();

    #listeners = new AbortController();
    #isDisposed = false;

    /**
     * @param {HTMLElement} panel  The panel that sizes the toy and receives pointer events.
     * @param {HTMLCanvasElement} canvas  The canvas inside the panel.
     * @param {Palette} palette
     */
    constructor(panel, canvas, palette) {
        super(panel);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('BoidsToy needs a 2D canvas context.');
        this.#canvas = canvas;
        this.#context = context;
        this.#palette = palette;
        this.#listenForPointer(panel);
    }

    /** @override */
    start() {
        if (this.#isDisposed || this.#frameId !== null) return;
        this.#lastFrameMs = 0;
        this.#frameId = requestAnimationFrame(this.#onFrame);
    }

    /** @override */
    stop() {
        if (this.#frameId === null) return;
        cancelAnimationFrame(this.#frameId);
        this.#frameId = null;
    }

    /**
     * Matches the canvas to the panel. The backing store is sized in device
     * pixels so the triangles stay sharp on high-density screens, and the
     * context is scaled so the rest of the code can think in CSS pixels.
     * @override
     */
    resize() {
        const widthPx = this.element.offsetWidth;
        const heightPx = this.element.offsetHeight;
        // The device pixel ratio can change too, for example when the window
        // moves to another screen, so it is re-read here rather than cached.
        const pixelRatio = Math.min(window.devicePixelRatio || 1, BOIDS_CONFIG.maxPixelRatio);
        if (!widthPx || !heightPx) return;
        if (widthPx === this.#widthPx && heightPx === this.#heightPx && pixelRatio === this.#pixelRatio) return;

        const isFirstSize = this.#boids.length === 0;
        const scaleX = this.#widthPx ? widthPx / this.#widthPx : 1;
        const scaleY = this.#heightPx ? heightPx / this.#heightPx : 1;
        this.#widthPx = widthPx;
        this.#heightPx = heightPx;
        this.#pixelRatio = pixelRatio;
        this.#canvas.width = Math.round(widthPx * pixelRatio);
        this.#canvas.height = Math.round(heightPx * pixelRatio);

        // Keep the existing flock on a resize, stretched to the new bounds
        // so a panel that suddenly doubles in width doesn't leave the whole
        // flock bunched up on one side.
        if (isFirstSize) {
            this.#createFlock();
            return;
        }
        for (const boid of this.#boids) {
            boid.position.set(boid.position.x * scaleX, boid.position.y * scaleY).wrap(widthPx, heightPx);
        }
    }

    /** @override */
    drawStill() {
        if (this.#widthPx) this.#render();
    }

    /** @override */
    dispose() {
        if (this.#isDisposed) return;
        this.#isDisposed = true;
        this.stop();
        this.#listeners.abort();
        this.#boids = [];
    }

    /**
     * The animation callback. An arrow function stored once, rather than a
     * method bound on every frame, so requestAnimationFrame always gets the
     * same function and no new closure is made per frame.
     * @param {number} nowMs
     */
    #onFrame = nowMs => {
        this.#frameId = requestAnimationFrame(this.#onFrame);
        const stepSec = this.#lastFrameMs
            ? Math.min((nowMs - this.#lastFrameMs) / 1000, BOIDS_CONFIG.maxStepSec)
            : BOIDS_CONFIG.firstStepSec;
        this.#lastFrameMs = nowMs;
        this.#update(stepSec);
        this.#render();
    };

    #createFlock() {
        const c = BOIDS_CONFIG;
        const byArea = (this.#widthPx * this.#heightPx) / c.areaPerBoidPx2;
        const count = Math.round(Math.min(c.maxCount, Math.max(c.minCount, byArea)));
        const colours = this.#palette.toys;

        this.#boids = [];
        for (let i = 0; i < count; i++) {
            this.#boids.push(new Boid(
                Math.random() * this.#widthPx,
                Math.random() * this.#heightPx,
                randomBetween(c.initialSpeedMinPxPerSec, c.initialSpeedMaxPxPerSec),
                colours[i % colours.length],
            ));
        }
    }

    /**
     * Mouse and touch both feed the same pointer. Touch listeners are
     * passive, which promises the browser we will never call
     * preventDefault(), so a finger dragged across the flock still scrolls
     * the page.
     * @param {HTMLElement} panel
     */
    #listenForPointer(panel) {
        const signal = this.#listeners.signal;
        const passive = { passive: true, signal };

        panel.addEventListener('mousemove', event => this.#pointAt(event.clientX, event.clientY), { signal });
        panel.addEventListener('mouseleave', () => this.#clearPointer(), { signal });
        panel.addEventListener('touchstart', event => this.#pointAtTouch(event), passive);
        panel.addEventListener('touchmove', event => this.#pointAtTouch(event), passive);
        panel.addEventListener('touchend', () => this.#clearPointer(), passive);
        // The browser takes the touch over (to scroll, say): treat it as lifted.
        panel.addEventListener('touchcancel', () => this.#clearPointer(), passive);
    }

    /** @param {TouchEvent} event */
    #pointAtTouch(event) {
        const touch = event.touches[0];
        if (touch) this.#pointAt(touch.clientX, touch.clientY);
    }

    /**
     * @param {number} clientX
     * @param {number} clientY
     */
    #pointAt(clientX, clientY) {
        const bounds = this.element.getBoundingClientRect();
        this.#pointer.set(clientX - bounds.left, clientY - bounds.top);
        if (this.#hasPreviousPointer) {
            const jumpPx = Math.hypot(this.#pointer.x - this.#previousPointer.x, this.#pointer.y - this.#previousPointer.y);
            this.#pointerJumpPx = Math.min(jumpPx, BOIDS_CONFIG.pointerJumpCapPx);
        }
        this.#previousPointer.copy(this.#pointer);
        this.#hasPreviousPointer = true;
        this.#hasPointer = true;
    }

    #clearPointer() {
        this.#hasPointer = false;
        this.#hasPreviousPointer = false;
    }

    /**
     * Advances the flock by one time step.
     *
     * Every rule changes velocity, then velocity moves position. Rules that
     * "blend towards" something (alignment, easing off over-speed, the
     * excitement fade) use 1 - e^(-rate·dt) rather than a fixed fraction per
     * frame; that gives the same result whether the step is one long frame
     * or two short ones.
     *
     * Neighbours are found by checking every pair, which is O(n²). With at
     * most 90 boids that is about 8,000 cheap checks a frame, well within
     * budget, so a spatial grid would only add code.
     * @param {number} stepSec
     */
    #update(stepSec) {
        const c = BOIDS_CONFIG;
        this.#pointerJumpPx *= Math.exp(-c.excitementDecayRatePerSec * stepSec);
        const flockExcitement = Math.min(this.#pointerJumpPx / c.pointerJumpForFullExcitementPx, 1);
        const alignmentBlend = 1 - Math.exp(-c.alignmentRatePerSec * stepSec);
        const overSpeedBlend = 1 - Math.exp(-c.overSpeedEaseRatePerSec * stepSec);

        for (const boid of this.#boids) {
            this.#applyFlocking(boid, alignmentBlend, stepSec);
            const excitement = this.#applyPointer(boid, flockExcitement, stepSec);
            this.#applyWander(boid, stepSec);
            this.#limitSpeed(boid, excitement, overSpeedBlend);
            boid.position.addScaled(boid.velocity, stepSec).wrap(this.#widthPx, this.#heightPx);
        }
    }

    /**
     * The three Reynolds rules. Separation uses the unit direction away from
     * each close neighbour, so a boid is pushed equally hard by any
     * neighbour inside the radius, however close.
     * @param {Boid} boid
     * @param {number} alignmentBlend
     * @param {number} stepSec
     */
    #applyFlocking(boid, alignmentBlend, stepSec) {
        const c = BOIDS_CONFIG;
        const separation = this.#separation.set(0, 0);
        const alignment = this.#alignment.set(0, 0);
        const cohesion = this.#cohesion.set(0, 0);
        let separationCount = 0;
        let alignmentCount = 0;
        let cohesionCount = 0;

        for (const other of this.#boids) {
            if (other === boid) continue;
            const dx = boid.position.x - other.position.x;
            const dy = boid.position.y - other.position.y;
            const distancePx = Math.hypot(dx, dy);

            if (distancePx < c.separationRadiusPx && distancePx > 0) {
                separation.x += dx / distancePx;
                separation.y += dy / distancePx;
                separationCount++;
            }
            if (distancePx < c.alignmentRadiusPx) {
                alignment.add(other.velocity);
                alignmentCount++;
            }
            if (distancePx < c.cohesionRadiusPx) {
                cohesion.add(other.position);
                cohesionCount++;
            }
        }

        if (separationCount) {
            boid.velocity.addScaled(separation, (c.separationPxPerSec2 * stepSec) / separationCount);
        }
        if (alignmentCount) {
            // alignment becomes (average velocity - own velocity)
            alignment.scale(1 / alignmentCount).sub(boid.velocity);
            boid.velocity.addScaled(alignment, alignmentBlend);
        }
        if (cohesionCount) {
            // cohesion becomes (neighbours' centre - own position)
            cohesion.scale(1 / cohesionCount).sub(boid.position);
            boid.velocity.addScaled(cohesion, c.cohesionPerSec2 * stepSec);
        }
    }

    /**
     * Pushes the boid away from the pointer, harder the closer it is and the
     * more excited the flock is. Returns how excited this boid is, which
     * sets its speed limit: boids right next to the pointer get a boost
     * even if the pointer is barely moving.
     * @param {Boid} boid
     * @param {number} flockExcitement  0 to 1
     * @param {number} stepSec
     * @returns {number} This boid's excitement, 0 to 1.
     */
    #applyPointer(boid, flockExcitement, stepSec) {
        if (!this.#hasPointer) return flockExcitement;
        const c = BOIDS_CONFIG;
        const away = this.#away.copy(boid.position).sub(this.#pointer);
        const distancePx = away.length();
        if (distancePx >= c.pointerRadiusPx || distancePx === 0) return flockExcitement;

        // 1 at the pointer, falling to 0 at the edge of its radius.
        const closeness = 1 - distancePx / c.pointerRadiusPx;
        const pushPxPerSec2 = closeness * (c.pointerPushPxPerSec2 + flockExcitement * c.pointerPushExcitedPxPerSec2);
        boid.velocity.addScaled(away, (pushPxPerSec2 * stepSec) / distancePx);
        return Math.max(flockExcitement, closeness * c.nearPointerExcitement);
    }

    /**
     * A gentle random drift. The wander angle takes a small random step
     * each frame and the boid is nudged that way, which keeps a calm flock
     * from flying in a perfectly straight line forever.
     * @param {Boid} boid
     * @param {number} stepSec
     */
    #applyWander(boid, stepSec) {
        const c = BOIDS_CONFIG;
        boid.wanderAngleRad += randomSigned() * c.wanderTurnRadPerSec * stepSec;
        const nudge = c.wanderPxPerSec2 * stepSec;
        boid.velocity.x += Math.cos(boid.wanderAngleRad) * nudge;
        boid.velocity.y += Math.sin(boid.wanderAngleRad) * nudge;
    }

    /**
     * Keeps speed between a minimum and a maximum that both rise with
     * excitement. Too fast eases down over a few frames, so a scattered boid
     * glides to a stop instead of hitting a wall. Too slow snaps straight up
     * to the minimum, and a boid that has stopped dead sets off along its
     * wander angle.
     * @param {Boid} boid
     * @param {number} excitement  0 to 1
     * @param {number} overSpeedBlend
     */
    #limitSpeed(boid, excitement, overSpeedBlend) {
        const c = BOIDS_CONFIG;
        const maxSpeed = c.maxSpeedPxPerSec + excitement * (c.maxSpeedExcitedPxPerSec - c.maxSpeedPxPerSec);
        const minSpeed = c.minSpeedPxPerSec + excitement * (c.minSpeedExcitedPxPerSec - c.minSpeedPxPerSec);
        const speed = boid.velocity.length();

        if (speed > maxSpeed) {
            const target = maxSpeed / speed;
            boid.velocity.scale(1 - overSpeedBlend + overSpeedBlend * target);
        } else if (speed < c.stoppedSpeedPxPerSec) {
            boid.velocity.setFromAngle(boid.wanderAngleRad, minSpeed);
        } else if (speed < minSpeed) {
            boid.velocity.setLength(minSpeed);
        }
    }

    /**
     * Draws the background and every boid as a triangle pointing the way it
     * flies. Rather than save/translate/rotate/restore for each boid, one
     * setTransform call builds the same matrix directly:
     *   pixel ratio × translate(position) × rotate(heading) × scale(size)
     */
    #render() {
        const c = BOIDS_CONFIG;
        const context = this.#context;
        const ratio = this.#pixelRatio;

        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.globalAlpha = 1;
        context.fillStyle = this.#palette.toyBackground;
        context.fillRect(0, 0, this.#widthPx, this.#heightPx);

        for (const boid of this.#boids) {
            const speed = boid.velocity.length();
            const boost = Math.min(speed / c.fullBoostSpeedPxPerSec, 1);
            const scale = (c.minScale + boost * c.extraScaleAtSpeed) * ratio;
            const heading = boid.velocity.angle();
            const cos = Math.cos(heading) * scale;
            const sin = Math.sin(heading) * scale;

            context.setTransform(cos, sin, -sin, cos, boid.position.x * ratio, boid.position.y * ratio);
            context.beginPath();
            context.moveTo(c.noseLengthPx, 0);
            context.lineTo(-c.tailBackPx, c.tailHalfWidthPx);
            context.lineTo(-c.tailBackPx, -c.tailHalfWidthPx);
            context.closePath();
            context.fillStyle = boid.colour;
            context.globalAlpha = c.minAlpha + boost * c.extraAlphaAtSpeed;
            context.fill();
        }

        context.setTransform(1, 0, 0, 1, 0, 0);
        context.globalAlpha = 1;
    }
}
