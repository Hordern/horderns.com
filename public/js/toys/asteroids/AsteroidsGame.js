// @ts-check
/**
 * The rules of the Asteroids game, and nothing else.
 *
 * This class owns the game state (ship, rocks, bullets, score, lives, wave)
 * and advances it in update(). It never touches the DOM, the canvas or the
 * clock: the size of the play area, the elapsed time and the state of the
 * controls are all passed in. That makes it easy to reason about, and it
 * is tested on its own with nothing but numbers (see tests/).
 *
 * The flow:
 *   WAITING  a fresh wave is on screen behind the instructions
 *   PLAYING  the controls work and time passes
 *   DEAD     out of lives; play() starts a new game
 *
 * Units: pixels, seconds, radians. The original was tuned at one step per
 * 60 Hz frame; the numbers below are those values converted to per-second.
 */
import { Vec2 } from '../../core/Vec2.js';
import { Asteroid, AsteroidSize, ASTEROID_KINDS } from './Asteroid.js';
import { Bullet } from './Bullet.js';
import { Ship } from './Ship.js';

export const GameState = Object.freeze({
    WAITING: 'waiting',
    PLAYING: 'playing',
    DEAD: 'dead',
});

/** @typedef {typeof GameState[keyof typeof GameState]} GameStateValue */

/**
 * Which controls are held down this step. The input layer fills one of
 * these in and the game only reads it.
 * @typedef {{ left: boolean, right: boolean, thrust: boolean, fire: boolean }} Controls
 */

export const GAME_CONFIG = Object.freeze({
    startingLives: 3,
    /** Wave n has this many large rocks plus n. */
    baseRocksPerWave: 2,
    /** New rocks never appear this close to the middle, where the ship starts. */
    spawnClearRadiusPx: 80,

    turnRadPerSec: 3.48,
    thrustPxPerSec2: 720,
    maxShipSpeedPxPerSec: 360,
    /** The ship slowly coasts to a stop: speed falls by e^(-rate·t). */
    shipDragRatePerSec: 0.724,
    /** The ship's hit circle; small, because the drawn ship is mostly point. */
    shipRadiusPx: 7,
    invincibleAfterSpawnSec: 2.33,

    bulletSpeedPxPerSec: 540,
    /** Bullets inherit some of the ship's speed, so shooting while moving feels right. */
    bulletInheritsShipVelocity: 0.4,
    bulletLifeSec: 0.867,
    /** Bullets start at the ship's nose rather than its centre. */
    muzzleOffsetPx: 15,
    fireIntervalSec: 0.22,
});

export class AsteroidsGame {
    /** @type {GameStateValue} */
    #state = GameState.WAITING;
    #widthPx = 0;
    #heightPx = 0;
    /** How many colours the renderer has for rocks. */
    #colourCount;

    /** @type {Ship | null} */
    #ship = null;
    /** @type {Asteroid[]} */
    #asteroids = [];
    /** @type {Bullet[]} */
    #bullets = [];
    #lives = 0;
    #score = 0;
    #highScore = 0;
    #wave = 1;

    /** Game time in seconds, used for the fire rate instead of a wall clock. */
    #clockSec = 0;
    #lastShotSec = -Infinity;

    // Scratch vectors for firing, reused so a shot only allocates its Bullet.
    #muzzle = new Vec2();
    #shotVelocity = new Vec2();

    /**
     * @param {number} colourCount  How many colours rocks can be drawn in.
     */
    constructor(colourCount) {
        this.#colourCount = Math.max(1, colourCount);
    }

    /** @returns {GameStateValue} */
    get state() { return this.#state; }
    /** @returns {Ship | null} */
    get ship() { return this.#ship; }
    /** @returns {readonly Asteroid[]} */
    get asteroids() { return this.#asteroids; }
    /** @returns {readonly Bullet[]} */
    get bullets() { return this.#bullets; }
    get lives() { return this.#lives; }
    get score() { return this.#score; }
    get highScore() { return this.#highScore; }
    get wave() { return this.#wave; }
    get widthPx() { return this.#widthPx; }
    get heightPx() { return this.#heightPx; }

    /**
     * Sets up a new game in the WAITING state. The best score survives.
     * @param {number} widthPx
     * @param {number} heightPx
     */
    reset(widthPx, heightPx) {
        this.#widthPx = widthPx;
        this.#heightPx = heightPx;
        this.#lives = GAME_CONFIG.startingLives;
        this.#score = 0;
        this.#wave = 1;
        this.#bullets = [];
        this.#clockSec = 0;
        this.#lastShotSec = -Infinity;
        this.#state = GameState.WAITING;
        this.#spawnShip();
        this.#spawnWave();
    }

    /**
     * Changes the size of the play area without restarting: the window was
     * resized or the phone rotated. Every object keeps its relative place
     * (a rock a third of the way across stays a third of the way across),
     * so nothing ends up outside the new area or bunched along one edge.
     * Score, lives, wave and state are untouched.
     * @param {number} widthPx
     * @param {number} heightPx
     */
    resize(widthPx, heightPx) {
        if (widthPx <= 0 || heightPx <= 0) return;
        const scaleX = this.#widthPx ? widthPx / this.#widthPx : 1;
        const scaleY = this.#heightPx ? heightPx / this.#heightPx : 1;
        this.#widthPx = widthPx;
        this.#heightPx = heightPx;

        /** @param {Vec2} position */
        const fit = position => position.set(position.x * scaleX, position.y * scaleY).wrap(widthPx, heightPx);
        if (this.#ship) fit(this.#ship.position);
        for (const asteroid of this.#asteroids) fit(asteroid.position);
        for (const bullet of this.#bullets) fit(bullet.position);
    }

    /** Starts play from WAITING, or a whole new game from DEAD. */
    play() {
        if (this.#state === GameState.DEAD) this.reset(this.#widthPx, this.#heightPx);
        this.#state = GameState.PLAYING;
    }

    /**
     * Advances the game. Does nothing unless PLAYING.
     * @param {number} stepSec
     * @param {Readonly<Controls>} controls
     */
    update(stepSec, controls) {
        if (this.#state !== GameState.PLAYING || !this.#ship) return;
        this.#clockSec += stepSec;
        this.#updateShip(this.#ship, stepSec, controls);
        if (controls.fire) this.#tryFire(this.#ship);
        this.#moveAsteroids(stepSec);
        this.#moveBullets(stepSec);
        this.#hitAsteroids();
        this.#checkShipCollision(this.#ship);
        if (this.#asteroids.length === 0) {
            this.#wave++;
            this.#spawnWave();
        }
    }

    #spawnShip() {
        this.#ship = new Ship(this.#widthPx / 2, this.#heightPx / 2, GAME_CONFIG.invincibleAfterSpawnSec);
    }

    /**
     * Places the wave's large rocks at random, re-rolling any that land too
     * close to the middle so the ship never spawns inside one. The play area
     * is always much bigger than the clear zone, so this ends quickly.
     */
    #spawnWave() {
        this.#asteroids = [];
        const count = GAME_CONFIG.baseRocksPerWave + this.#wave;
        const centreX = this.#widthPx / 2;
        const centreY = this.#heightPx / 2;
        for (let i = 0; i < count; i++) {
            let x = 0;
            let y = 0;
            do {
                x = Math.random() * this.#widthPx;
                y = Math.random() * this.#heightPx;
            } while (Math.hypot(x - centreX, y - centreY) < GAME_CONFIG.spawnClearRadiusPx);
            this.#addAsteroid(x, y, AsteroidSize.LARGE);
        }
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {import('./Asteroid.js').AsteroidSizeValue} size
     */
    #addAsteroid(x, y, size) {
        const colourIndex = Math.floor(Math.random() * this.#colourCount);
        this.#asteroids.push(new Asteroid(x, y, size, colourIndex));
    }

    /**
     * Turning and thrust follow the controls. Speed is capped, then drag is
     * applied, then the ship moves and wraps around the edges.
     * @param {Ship} ship
     * @param {number} stepSec
     * @param {Readonly<Controls>} controls
     */
    #updateShip(ship, stepSec, controls) {
        const c = GAME_CONFIG;
        if (controls.left) ship.angleRad -= c.turnRadPerSec * stepSec;
        if (controls.right) ship.angleRad += c.turnRadPerSec * stepSec;

        ship.isThrusting = controls.thrust;
        if (ship.isThrusting) {
            const push = c.thrustPxPerSec2 * stepSec;
            ship.velocity.x += Math.cos(ship.angleRad) * push;
            ship.velocity.y += Math.sin(ship.angleRad) * push;
        }
        if (ship.velocity.length() > c.maxShipSpeedPxPerSec) ship.velocity.setLength(c.maxShipSpeedPxPerSec);
        ship.velocity.scale(Math.exp(-c.shipDragRatePerSec * stepSec));
        ship.position.addScaled(ship.velocity, stepSec).wrap(this.#widthPx, this.#heightPx);

        if (ship.invincibleSec > 0) ship.invincibleSec = Math.max(0, ship.invincibleSec - stepSec);
    }

    /**
     * Holding fire shoots at a steady rate rather than once per key press.
     * @param {Ship} ship
     */
    #tryFire(ship) {
        const c = GAME_CONFIG;
        if (this.#clockSec - this.#lastShotSec < c.fireIntervalSec) return;
        this.#lastShotSec = this.#clockSec;

        this.#muzzle.copy(ship.position);
        this.#muzzle.x += Math.cos(ship.angleRad) * c.muzzleOffsetPx;
        this.#muzzle.y += Math.sin(ship.angleRad) * c.muzzleOffsetPx;
        this.#shotVelocity
            .setFromAngle(ship.angleRad, c.bulletSpeedPxPerSec)
            .addScaled(ship.velocity, c.bulletInheritsShipVelocity);
        this.#bullets.push(new Bullet(this.#muzzle, this.#shotVelocity, c.bulletLifeSec));
    }

    /** @param {number} stepSec */
    #moveAsteroids(stepSec) {
        for (const asteroid of this.#asteroids) {
            asteroid.position.addScaled(asteroid.velocity, stepSec).wrap(this.#widthPx, this.#heightPx);
            asteroid.angleRad += asteroid.spinRadPerSec * stepSec;
        }
    }

    /**
     * Moves bullets and drops the expired ones. Walks backwards so removing
     * an item doesn't skip the next one.
     * @param {number} stepSec
     */
    #moveBullets(stepSec) {
        for (let i = this.#bullets.length - 1; i >= 0; i--) {
            const bullet = this.#bullets[i];
            bullet.position.addScaled(bullet.velocity, stepSec).wrap(this.#widthPx, this.#heightPx);
            bullet.lifeSec -= stepSec;
            if (bullet.lifeSec <= 0) this.#bullets.splice(i, 1);
        }
    }

    /**
     * Bullet against rock is a point-in-circle test. Only the first hit in
     * a step counts, which matches the original; at the fire rate used here
     * two hits landing in the same 16 ms are rare enough not to matter.
     */
    #hitAsteroids() {
        for (let b = this.#bullets.length - 1; b >= 0; b--) {
            const bullet = this.#bullets[b];
            for (let a = this.#asteroids.length - 1; a >= 0; a--) {
                const asteroid = this.#asteroids[a];
                const dx = bullet.position.x - asteroid.position.x;
                const dy = bullet.position.y - asteroid.position.y;
                if (Math.hypot(dx, dy) < asteroid.radiusPx) {
                    this.#bullets.splice(b, 1);
                    this.#breakAsteroid(a);
                    return;
                }
            }
        }
    }

    /**
     * Scores the rock and replaces it with two smaller ones flying off in
     * random directions, unless it was already the smallest size.
     * @param {number} index
     */
    #breakAsteroid(index) {
        const [asteroid] = this.#asteroids.splice(index, 1);
        const kind = ASTEROID_KINDS[asteroid.size];
        this.#score += kind.points;
        this.#highScore = Math.max(this.#highScore, this.#score);
        if (!kind.splitsInto) return;
        this.#addAsteroid(asteroid.position.x, asteroid.position.y, kind.splitsInto);
        this.#addAsteroid(asteroid.position.x, asteroid.position.y, kind.splitsInto);
    }

    /**
     * Circle against circle. A hit costs a life and respawns the ship in the
     * middle, invincible for a moment; the last life ends the game.
     * @param {Ship} ship
     */
    #checkShipCollision(ship) {
        if (ship.isInvincible) return;
        for (const asteroid of this.#asteroids) {
            const dx = ship.position.x - asteroid.position.x;
            const dy = ship.position.y - asteroid.position.y;
            if (Math.hypot(dx, dy) >= asteroid.radiusPx + GAME_CONFIG.shipRadiusPx) continue;

            this.#lives--;
            if (this.#lives <= 0) this.#state = GameState.DEAD;
            else this.#spawnShip();
            return;
        }
    }
}

