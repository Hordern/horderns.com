// @ts-check
/**
 * Lines: five soft coloured ribbons that chase the mouse or a finger.
 *
 * Each ribbon is a chain of points. The head is tied to a target by a
 * spring (pulled towards it, slowed by friction, so it overshoots and
 * settles); every other point eases towards the one in front of it, so the
 * body trails behind like a tail. The ribbons have different springs and
 * friction, which is why they fan out instead of moving as one.
 *
 * The target is the pointer while someone is interacting. After a couple
 * of idle seconds it switches to a point that wanders around the panel by
 * itself, so the panel is never empty and never frozen.
 *
 * Drawing uses WebGL through OGL's Polyline, which turns each chain into a
 * triangle strip. The vertex shader below gives the strip its thickness and
 * tapers it towards both ends. OGL is a pinned copy hosted with the site
 * (js/vendor/ogl/), and only this file knows about it. If it can't load,
 * or WebGL isn't available, main.js simply leaves this toy out.
 *
 * Context loss: the browser can take a WebGL context away at any time (a
 * GPU reset, a driver update, too many contexts open). Everything OGL made
 * on the GPU is gone at that point. This toy asks for the context back
 * and, when it returns, rebuilds its renderer and ribbons on the same
 * canvas and carries on. If it doesn't come back within a few seconds, it
 * tells main.js through onContextGone, which hides the panel.
 *
 * Time: the spring maths was tuned at one step per 60 Hz frame. Rather than
 * re-derive it for variable steps, the simulation runs at a fixed 60 steps
 * per second and catches up with however much real time has passed. That
 * keeps the feel identical on 60, 120 or 144 Hz screens.
 */
import { Toy } from '../core/Toy.js';
import { randomAngleRad, randomBetween, randomSigned } from '../core/random.js';

/** @typedef {import('../core/palette.js').Palette} Palette */

/**
 * The slice of OGL this toy uses. OGL ships no types, so these describe
 * just enough of it for the checker to follow along.
 *
 * @typedef {{
 *   x: number, y: number, z: number,
 *   set(x: number, y?: number, z?: number): OglVec3,
 *   copy(v: OglVec3): OglVec3,
 *   add(v: OglVec3): OglVec3,
 *   sub(v: OglVec3): OglVec3,
 *   multiply(n: number): OglVec3,
 *   lerp(v: OglVec3, t: number): OglVec3,
 * }} OglVec3
 *
 * @typedef {{ r: number, g: number, b: number }} OglColor
 * @typedef {{ setParent(parent: object): void }} OglMesh
 * @typedef {{ mesh: OglMesh, updateGeometry(): void, resize(): void }} OglPolyline
 * @typedef {{
 *   gl: WebGLRenderingContext & { canvas: HTMLCanvasElement },
 *   setSize(width: number, height: number): void,
 *   render(options: { scene: object }): void,
 * }} OglRenderer
 *
 * @typedef {{
 *   Renderer: new (options: { dpr: number, canvas?: HTMLCanvasElement }) => OglRenderer,
 *   Transform: new () => object,
 *   Polyline: new (gl: WebGLRenderingContext, options: {
 *     points: OglVec3[], vertex: string,
 *     uniforms: Record<string, { value: unknown }>,
 *   }) => OglPolyline,
 *   Vec3: new (x?: number, y?: number, z?: number) => OglVec3,
 *   Color: new (hex: string) => OglColor,
 * }} OglModule
 */

/**
 * OGL 0.0.32, copied unchanged into the site so a CDN outage or a new
 * release can't change the page. See js/vendor/ogl/SOURCE.txt. Relative to
 * this file; the homepage's import map adds the release number.
 *
 * Named .js, not the .mjs it ships as: the host serves .mjs files as
 * application/octet-stream, and browsers refuse to run a module with that
 * type. Every file under public/ is .js for the same reason (a test checks).
 */
const OGL_PATH = '../vendor/ogl/ogl.js';

const LINES_CONFIG = Object.freeze({
    pointsPerLine: 20,

    /** Head spring strength and friction, per 60 Hz step, picked per line. */
    springMin: 0.02,
    springMax: 0.1,
    frictionMin: 0.7,
    frictionMax: 0.95,
    /** Each body point moves this fraction of the way to the one ahead, per step. */
    trailFollow: 0.9,
    /** Lines aim slightly apart, in clip-space units, so they don't overlap exactly. */
    aimOffsetMax: 0.02,
    /** The shared aim point moves this fraction towards the target, per step. */
    aimFollow: 0.2,

    thicknessMinPx: 14,
    thicknessMaxPx: 34,
    /** Rendering above 2x costs a lot of fill rate for no visible gain. */
    maxPixelRatio: 2,

    /** After this long without pointer input, the lines drift on their own. */
    idleAfterMs: 2500,

    /** The wandering target moves at a steady speed, in half-panels per second. */
    driftSpeedPerSec: 1.5,
    /** How sharply its heading can change, in radians per second at most. */
    driftTurnRadPerSec: 3,
    /** Its home area, as a fraction of the half-panel, horizontally and vertically. */
    driftRangeX: 0.7,
    driftRangeY: 0.6,
    /** Past this fraction of the home area it starts steering back to the middle. */
    driftReturnStart: 0.6,
    /** How quickly the steering back builds up past that point. */
    driftReturnRamp: 4,
    driftReturnRadPerSec: 3,
    /** Where the drift starts, within the middle of the panel. */
    driftStartRangeX: 0.4,
    driftStartRangeY: 0.3,

    /** Steps simulated before the first frame, so the lines start mid-flight. */
    warmUpSteps: 90,
    /** The fixed simulation step. */
    stepSec: 1 / 60,
    /** At most this many catch-up steps per frame, after a long pause. */
    maxStepsPerFrame: 4,

    /** How long to wait for a lost WebGL context to come back before giving up. */
    contextRestoreWaitMs: 3000,
});

/**
 * Builds each ribbon as a strip of quads. OGL's Polyline supplies the
 * neighbouring points (prev and next) for every vertex; the shader turns
 * the direction between them into a sideways normal and pushes the vertex
 * out along it. Aspect-ratio corrections keep the width even on wide
 * panels, and the pow() term narrows the ribbon towards both ends.
 */
const VERTEX_SHADER = `
    attribute vec3 position; attribute vec3 next; attribute vec3 prev;
    attribute vec2 uv; attribute float side;
    uniform vec2 uResolution; uniform float uDPR; uniform float uThickness;
    vec4 getPosition() {
        vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
        vec2 nextScreen = next.xy * aspect;
        vec2 prevScreen = prev.xy * aspect;
        vec2 tangent = normalize(nextScreen - prevScreen);
        vec2 normal = vec2(-tangent.y, tangent.x);
        normal /= aspect;
        normal *= 1.0 - pow(abs(uv.y - 0.5) * 1.9, 2.0);
        float pixelWidth = 1.0 / (uResolution.y / uDPR);
        normal *= pixelWidth * uThickness;
        float dist = length(nextScreen - prevScreen);
        normal *= smoothstep(0.0, 0.02, dist);
        vec4 current = vec4(position, 1);
        current.xy -= normal * side;
        return current;
    }
    void main() { gl_Position = getPosition(); }
`;

/** One ribbon: its points, its spring settings and its OGL mesh. */
class Line {
    /**
     * @param {OglModule} ogl
     * @param {WebGLRenderingContext} gl
     * @param {object} scene
     * @param {string} colour
     */
    constructor(ogl, gl, scene, colour) {
        const c = LINES_CONFIG;
        /** @readonly */
        this.spring = randomBetween(c.springMin, c.springMax);
        /** @readonly */
        this.friction = randomBetween(c.frictionMin, c.frictionMax);
        this.velocity = new ogl.Vec3();
        /** @readonly A small fixed nudge so each line aims at a slightly different spot. */
        this.offset = new ogl.Vec3(randomBetween(-c.aimOffsetMax, c.aimOffsetMax));

        /** @type {OglVec3[]} Head first. */
        this.points = [];
        for (let i = 0; i < c.pointsPerLine; i++) this.points.push(new ogl.Vec3());

        this.polyline = new ogl.Polyline(gl, {
            points: this.points,
            vertex: VERTEX_SHADER,
            uniforms: {
                uColor: { value: new ogl.Color(colour) },
                uThickness: { value: randomBetween(c.thicknessMinPx, c.thicknessMaxPx) },
            },
        });
        this.polyline.mesh.setParent(scene);
    }
}

export class LinesToy extends Toy {
    /**
     * Loads OGL. Kept here so no other file knows the library exists.
     * Throws if the file can't be fetched.
     * @returns {Promise<OglModule>}
     */
    static async loadLibrary() {
        return /** @type {OglModule} */ (await import(OGL_PATH));
    }

    /** @type {OglModule} */
    #ogl;
    /** @type {Palette} */
    #palette;
    /** Called once if the WebGL context is lost and doesn't come back. */
    #onContextGone;

    // Everything below lives on the GPU, so it is rebuilt after a context loss.
    /** @type {OglRenderer} */
    #renderer;
    /** @type {object} */
    #scene = {};
    /** @type {Line[]} */
    #lines = [];
    #isContextLost = false;
    /** @type {ReturnType<typeof setTimeout> | null} */
    #giveUpTimer = null;

    /** Pointer position in clip space: -1 to 1, y up. */
    #pointer;
    /** Where the lines are currently heading; chases the target. */
    #aim;
    /** The target this step: the pointer, or the drift point when idle. */
    #target;
    /** Scratch vector for the spring maths. */
    #scratch;
    #lastInteractionMs = -Infinity;

    /** The wandering idle target, in clip space, and its heading. */
    #driftX = 0;
    #driftY = 0;
    #driftHeadingRad = 0;

    #widthPx = 0;
    #heightPx = 0;
    /** @type {number | null} */
    #frameId = null;
    #lastFrameMs = 0;
    /** Real time not yet simulated, in seconds. */
    #pendingSec = 0;

    #listeners = new AbortController();
    #isDisposed = false;

    /**
     * @param {HTMLElement} panel  The panel to draw in; the canvas is added to it.
     * @param {Palette} palette
     * @param {OglModule} ogl  From LinesToy.loadLibrary().
     * @param {() => void} onContextGone  Called if WebGL is lost for good.
     */
    constructor(panel, palette, ogl, onContextGone) {
        super(panel);
        const c = LINES_CONFIG;
        this.#ogl = ogl;
        this.#palette = palette;
        this.#onContextGone = onContextGone;
        this.#renderer = this.#build();
        const gl = this.#renderer.gl;

        this.#pointer = new ogl.Vec3();
        this.#aim = new ogl.Vec3();
        this.#target = new ogl.Vec3();
        this.#scratch = new ogl.Vec3();

        this.#driftX = randomBetween(-c.driftStartRangeX, c.driftStartRangeX);
        this.#driftY = randomBetween(-c.driftStartRangeY, c.driftStartRangeY);
        this.#driftHeadingRad = randomAngleRad();
        this.#warmUp();

        // Added last, once everything that can throw has succeeded, so a
        // failure never leaves a broken canvas on the page.
        panel.insertBefore(gl.canvas, panel.firstChild);
        this.#listenForPointer(panel);
        this.#listenForContextLoss(gl.canvas);
    }

    /** @override */
    start() {
        if (this.#isDisposed || this.#frameId !== null) return;
        this.#lastFrameMs = 0;
        this.#pendingSec = 0;
        this.#frameId = requestAnimationFrame(this.#onFrame);
    }

    /** @override */
    stop() {
        if (this.#frameId === null) return;
        cancelAnimationFrame(this.#frameId);
        this.#frameId = null;
    }

    /** @override */
    resize() {
        const widthPx = this.element.offsetWidth;
        const heightPx = this.element.offsetHeight;
        if (!widthPx || !heightPx || (widthPx === this.#widthPx && heightPx === this.#heightPx)) return;
        this.#widthPx = widthPx;
        this.#heightPx = heightPx;
        this.#renderer.setSize(widthPx, heightPx);
        // Polyline keeps the resolution in a uniform for the shader.
        for (const line of this.#lines) line.polyline.resize();
        this.#render();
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
        if (this.#giveUpTimer !== null) clearTimeout(this.#giveUpTimer);
        this.#giveUpTimer = null;
        this.#listeners.abort();
        this.#renderer.gl.canvas.remove();
        // Ask the browser to free the GPU context now rather than whenever
        // the canvas is garbage collected.
        this.#renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    }

    /** @param {number} nowMs */
    #onFrame = nowMs => {
        this.#frameId = requestAnimationFrame(this.#onFrame);
        // Nothing can be drawn without a context; wait for it to return.
        if (this.#isContextLost) return;
        const c = LINES_CONFIG;
        this.#pendingSec += this.#lastFrameMs ? (nowMs - this.#lastFrameMs) / 1000 : c.stepSec;
        this.#lastFrameMs = nowMs;

        let steps = 0;
        while (this.#pendingSec >= c.stepSec && steps < c.maxStepsPerFrame) {
            this.#update(c.stepSec, nowMs);
            this.#pendingSec -= c.stepSec;
            steps++;
        }
        // After a long gap, drop the time we couldn't catch up on rather
        // than fast-forwarding through it over the next few frames.
        if (steps === c.maxStepsPerFrame) this.#pendingSec = 0;
        this.#render();
    };

    /**
     * Creates the renderer, scene and ribbons: everything that lives on the
     * GPU. Called once at startup with no canvas (OGL makes one), and again
     * with the existing canvas after a lost context comes back.
     * @param {HTMLCanvasElement} [canvas]
     * @returns {OglRenderer}
     */
    #build(canvas) {
        const ogl = this.#ogl;
        const dpr = Math.min(window.devicePixelRatio || 1, LINES_CONFIG.maxPixelRatio);
        const renderer = new ogl.Renderer({ dpr, canvas });
        const gl = renderer.gl;
        if (!gl) throw new Error('LinesToy needs WebGL.');

        const background = new ogl.Color(this.#palette.toyBackground);
        gl.clearColor(background.r, background.g, background.b, 1);

        this.#scene = new ogl.Transform();
        this.#lines = this.#palette.toys.map(colour => new Line(ogl, gl, this.#scene, colour));
        return renderer;
    }

    /**
     * preventDefault() on webglcontextlost is how a page tells the browser
     * it wants the context back; without it, it never returns.
     * @param {HTMLCanvasElement} canvas
     */
    #listenForContextLoss(canvas) {
        const signal = this.#listeners.signal;
        canvas.addEventListener('webglcontextlost', event => {
            event.preventDefault();
            this.#isContextLost = true;
            if (this.#giveUpTimer === null) {
                this.#giveUpTimer = setTimeout(() => this.#giveUp(), LINES_CONFIG.contextRestoreWaitMs);
            }
        }, { signal });
        canvas.addEventListener('webglcontextrestored', () => this.#recover(canvas), { signal });
    }

    /** @param {HTMLCanvasElement} canvas */
    #recover(canvas) {
        if (this.#isDisposed) return;
        if (this.#giveUpTimer !== null) clearTimeout(this.#giveUpTimer);
        this.#giveUpTimer = null;
        try {
            this.#renderer = this.#build(canvas);
        } catch (error) {
            console.warn('Lines could not rebuild after losing WebGL.', error);
            this.#giveUp();
            return;
        }
        this.#isContextLost = false;
        this.#warmUp();
        // Forget the old size so resize() sets up the new renderer.
        this.#widthPx = 0;
        this.#heightPx = 0;
        this.resize();
    }

    #giveUp() {
        this.#giveUpTimer = null;
        if (this.#isDisposed) return;
        this.#onContextGone();
    }

    /** Runs the simulation a little so the first frame isn't a dot in the middle. */
    #warmUp() {
        this.#updateDrift(0);
        this.#aim.copy(this.#target);
        for (let i = 0; i < LINES_CONFIG.warmUpSteps; i++) this.#update(LINES_CONFIG.stepSec, -Infinity);
    }

    /** @param {HTMLElement} panel */
    #listenForPointer(panel) {
        const signal = this.#listeners.signal;
        const passive = { passive: true, signal };
        panel.addEventListener('mousemove', event => this.#pointAt(event.clientX, event.clientY), { signal });
        panel.addEventListener('touchstart', event => this.#pointAtTouch(event), passive);
        panel.addEventListener('touchmove', event => this.#pointAtTouch(event), passive);
    }

    /** @param {TouchEvent} event */
    #pointAtTouch(event) {
        const touch = event.touches[0];
        if (touch) this.#pointAt(touch.clientX, touch.clientY);
    }

    /**
     * Converts a screen position to clip space, where the panel runs from
     * -1 to 1 on both axes and y points up.
     * @param {number} clientX
     * @param {number} clientY
     */
    #pointAt(clientX, clientY) {
        const bounds = this.element.getBoundingClientRect();
        this.#pointer.set(
            ((clientX - bounds.left) / bounds.width) * 2 - 1,
            ((clientY - bounds.top) / bounds.height) * -2 + 1,
            0,
        );
        this.#lastInteractionMs = performance.now();
    }

    /**
     * One fixed simulation step.
     * @param {number} stepSec
     * @param {number} nowMs
     */
    #update(stepSec, nowMs) {
        const c = LINES_CONFIG;
        if (nowMs - this.#lastInteractionMs < c.idleAfterMs) {
            this.#target.copy(this.#pointer);
            // Move the drift point too, so when the visitor stops it carries
            // on from where they left the lines instead of jumping away.
            this.#driftX = this.#pointer.x;
            this.#driftY = this.#pointer.y;
        } else {
            this.#updateDrift(stepSec);
        }
        this.#aim.lerp(this.#target, c.aimFollow);
        for (const line of this.#lines) this.#updateLine(line);
    }

    /**
     * The spring on the head: acceleration towards (aim + offset), then
     * friction, then move. Body points each close most of the gap to the
     * point ahead. Points are visited tail first so each one follows where
     * the point ahead was at the start of the step, which keeps the ribbon
     * from collapsing in one go.
     * @param {Line} line
     */
    #updateLine(line) {
        const points = line.points;
        for (let i = points.length - 1; i > 0; i--) {
            points[i].lerp(points[i - 1], LINES_CONFIG.trailFollow);
        }
        const head = points[0];
        this.#scratch.copy(this.#aim).add(line.offset).sub(head).multiply(line.spring);
        line.velocity.add(this.#scratch).multiply(line.friction);
        head.add(line.velocity);
        line.polyline.updateGeometry();
    }

    /**
     * The idle target. It moves at a constant speed while its heading takes
     * a small random walk. Near the edge of its home area it turns back
     * towards the middle, harder the further out it is. The turn uses the
     * shortest way round: atan2(sin, cos) folds the angle difference into
     * -π..π so it never spins the long way.
     * @param {number} stepSec
     */
    #updateDrift(stepSec) {
        const c = LINES_CONFIG;
        this.#driftHeadingRad += randomSigned() * c.driftTurnRadPerSec * stepSec;

        const edge = Math.max(Math.abs(this.#driftX) / c.driftRangeX, Math.abs(this.#driftY) / c.driftRangeY);
        if (edge > c.driftReturnStart) {
            const towardsCentre = Math.atan2(-this.#driftY, -this.#driftX);
            const raw = towardsCentre - this.#driftHeadingRad;
            const turn = Math.atan2(Math.sin(raw), Math.cos(raw));
            const strength = Math.min(1, (edge - c.driftReturnStart) * c.driftReturnRamp);
            this.#driftHeadingRad += turn * strength * c.driftReturnRadPerSec * stepSec;
        }

        this.#driftX += Math.cos(this.#driftHeadingRad) * c.driftSpeedPerSec * stepSec;
        this.#driftY += Math.sin(this.#driftHeadingRad) * c.driftSpeedPerSec * stepSec;
        this.#target.set(this.#driftX, this.#driftY, 0);
    }

    #render() {
        if (this.#isContextLost) return;
        this.#renderer.render({ scene: this.#scene });
    }
}
