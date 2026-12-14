// @ts-check
/**
 * The rules of Cavern: one level's worth of play.
 *
 * The camera scrolls along the cave at the level's scroll speed and the
 * ship is carried with it. The player shoots forwards and drops bombs.
 * Fuel drains all the time, and hitting a fuel tank (with a shot or a
 * bomb) tops it up. Touching rock, a rocket, a mine or anything else in
 * the cave costs a life, and the ship comes back at the last checkpoint it
 * passed, with everything from there on put back as it was. The level is
 * done when the camera reaches the end of the cave.
 *
 * This file knows nothing about screens, keys or Pixi. It is advanced by
 * update(dtSec, input) and read by the renderer and the HUD. That keeps
 * it testable in Node, and it's where the time goes in a frame, so it is
 * written to be easy to tune by hand:
 *
 * - Nothing is allocated during update(). Bullets, bombs and explosions
 *   live in fixed pools; entities are made once per level.
 * - Entities are sorted along the cave, and only those in a window around
 *   the camera are updated and tested (see #windowStart). The window's
 *   left edge only moves forwards, except after a crash.
 * - Loops are plain indexed for-loops over arrays, with no callbacks.
 */
import { Terrain } from './Terrain.js';
import { Ship, SHIP_SIZE } from './Ship.js';
import { Entity, EntityState } from './Entity.js';
import { BodyPool } from './BodyPool.js';
import { EntityType } from './Level.js';

export const GameState = Object.freeze({
    /** Placed and waiting for the player to start. */
    READY: 'ready',
    PLAYING: 'playing',
    /** Exploding; the ship comes back or the game ends after a short pause. */
    CRASHED: 'crashed',
    LEVEL_DONE: 'level-done',
    GAME_OVER: 'game-over',
});

/**
 * Pool sizes are the most a level's rules may ask for (see RULE_FIELDS),
 * so a level can't run out. Sizes are in units.
 */
const GAME_CONFIG = Object.freeze({
    bulletPoolSize: 20,
    bombPoolSize: 10,
    explosionPoolSize: 24,
    bulletSizeUnits: 1.5,
    bombSizeUnits: 2.5,
    smallExplosionUnits: 9,
    largeExplosionUnits: 20,
    explosionLifeSec: 0.5,
    /** Entities this far behind the camera are left alone for good. */
    behindCameraUnits: 24,
    /** Extra look-ahead past the furthest an entity could react from. */
    aheadMarginUnits: 32,
});

/**
 * @typedef {{ score: number, lives: number }} Carry
 * What moves from one level to the next.
 */

export class CavernGame {
    /** @readonly */ level;
    /** @readonly */ terrain;
    /** @readonly */ ship = new Ship();
    /** @readonly @type {readonly Entity[]} Sorted along the cave. */ entities;
    /** @readonly */ bullets = new BodyPool(GAME_CONFIG.bulletPoolSize);
    /** @readonly */ bombs = new BodyPool(GAME_CONFIG.bombPoolSize);
    /** @readonly */ explosions = new BodyPool(GAME_CONFIG.explosionPoolSize);

    /** @type {string} A GameState. */
    state = GameState.READY;
    score = 0;
    lives = 0;
    fuel = 0;
    /** The left edge of the view, in world units. */
    cameraX = 0;
    /** Seconds of play in this level. Mines bob on it. */
    timeSec = 0;

    #rules;
    #viewWidth;
    #viewHeight;
    #maxCameraX;
    #aheadUnits;
    #checkpointIndex = 0;
    #fireCooldownSec = 0;
    #bombCooldownSec = 0;
    #crashTimerSec = 0;
    /** Index of the first entity that could still matter. */
    #windowStart = 0;

    /**
     * @param {Readonly<import('./Level.js').LevelData>} level  from parseLevel()
     * @param {Carry} [carry]  score and lives from the previous level
     */
    constructor(level, carry) {
        this.level = level;
        this.terrain = new Terrain(level.terrain);
        this.entities = Object.freeze(level.entities.map(spec => new Entity(spec, this.terrain)));
        this.#rules = level.rules;
        this.#viewWidth = level.view.widthUnits;
        this.#viewHeight = level.view.heightUnits;
        this.#maxCameraX = this.terrain.lengthUnits - this.#viewWidth;
        // A rocket reacts when the ship is within its launch distance, and
        // the ship can be up to shipZoneUnits into the view, so anything
        // further ahead than that can't do anything yet.
        this.#aheadUnits = Math.max(this.#viewWidth, this.#rules.shipZoneUnits + this.#rules.rocketTriggerUnits) + GAME_CONFIG.aheadMarginUnits;
        this.score = carry?.score ?? 0;
        this.lives = carry?.lives ?? this.#rules.lives;
        this.#respawn();
    }

    get viewWidthUnits() { return this.#viewWidth; }
    get viewHeightUnits() { return this.#viewHeight; }
    get fuelMax() { return this.#rules.fuelMax; }
    get explosionLifeSec() { return GAME_CONFIG.explosionLifeSec; }
    /** 0 at the start of the cave, 1 at the end. */
    get progress() { return this.#maxCameraX > 0 ? this.cameraX / this.#maxCameraX : 1; }
    /** @returns {Carry} */
    get carry() { return { score: this.score, lives: this.lives }; }

    start() {
        if (this.state === GameState.READY) this.state = GameState.PLAYING;
    }

    /**
     * Advances the game. Call with small, steady steps (the loop uses a
     * fixed step); large steps would let bullets pass through things.
     * @param {number} dtSec
     * @param {import('./InputState.js').InputState} input
     */
    update(dtSec, input) {
        this.#updateExplosions(dtSec);
        if (this.state === GameState.CRASHED) {
            this.#crashTimerSec -= dtSec;
            if (this.#crashTimerSec <= 0) this.#afterCrash();
            return;
        }
        if (this.state !== GameState.PLAYING) return;

        this.timeSec += dtSec;
        const before = this.cameraX;
        this.cameraX = Math.min(this.cameraX + this.#rules.scrollUnitsPerSec * dtSec, this.#maxCameraX);
        this.ship.update(dtSec, input, this.#rules, this.cameraX, this.cameraX - before, this.#viewHeight, this.fuel > 0);
        this.fuel = Math.max(0, this.fuel - this.#rules.fuelDrainPerSec * dtSec);
        this.#passCheckpoints();
        this.#fireWeapons(dtSec, input);
        this.#advanceWindow();
        this.#updateEntities(dtSec);
        this.#updateBullets(dtSec);
        this.#updateBombs(dtSec);
        this.#checkShip();

        if (this.state === GameState.PLAYING && this.cameraX >= this.#maxCameraX) {
            this.state = GameState.LEVEL_DONE;
            this.score += this.level.scores.levelBonus;
        }
    }

    // ── Steps of update() ─────────────────────────────────────────────

    #passCheckpoints() {
        const checkpoints = this.level.checkpoints;
        while (this.#checkpointIndex + 1 < checkpoints.length
            && this.ship.x >= this.terrain.columnX(checkpoints[this.#checkpointIndex + 1])) {
            this.#checkpointIndex++;
        }
    }

    /**
     * Holding fire shoots every fireIntervalSec, up to maxBullets on
     * screen at once. Bombs work the same way. Bullets leave from the nose
     * and keep the camera's speed on top of their own; bombs fall from the
     * belly with a forward push and gravity.
     * @param {number} dtSec
     * @param {import('./InputState.js').InputState} input
     */
    #fireWeapons(dtSec, input) {
        const rules = this.#rules;
        const ship = this.ship;
        this.#fireCooldownSec = Math.max(0, this.#fireCooldownSec - dtSec);
        this.#bombCooldownSec = Math.max(0, this.#bombCooldownSec - dtSec);

        if (input.fire && this.#fireCooldownSec === 0 && this.bullets.activeCount() < rules.maxBullets) {
            this.bullets.spawn(ship.x + SHIP_SIZE.widthUnits / 2, ship.y, rules.bulletUnitsPerSec + rules.scrollUnitsPerSec, 0, GAME_CONFIG.bulletSizeUnits);
            this.#fireCooldownSec = rules.fireIntervalSec;
        }
        if (input.bomb && this.#bombCooldownSec === 0 && this.bombs.activeCount() < rules.maxBombs) {
            this.bombs.spawn(ship.x, ship.y + SHIP_SIZE.heightUnits / 2, rules.scrollUnitsPerSec + rules.bombForwardUnitsPerSec, 0, GAME_CONFIG.bombSizeUnits);
            this.#bombCooldownSec = rules.bombIntervalSec;
        }
    }

    /** Moves the window's left edge past anything now well behind the camera. */
    #advanceWindow() {
        const entities = this.entities;
        const leftEdge = this.cameraX - GAME_CONFIG.behindCameraUnits;
        while (this.#windowStart < entities.length && entities[this.#windowStart].x < leftEdge) this.#windowStart++;
    }

    /** The x beyond which nothing needs updating or testing yet. */
    #windowEnd() {
        return this.cameraX + this.#aheadUnits;
    }

    /** @param {number} dtSec */
    #updateEntities(dtSec) {
        const entities = this.entities;
        const end = this.#windowEnd();
        for (let i = this.#windowStart; i < entities.length; i++) {
            const entity = entities[i];
            if (entity.x > end) break;
            if (entity.update(dtSec, this.timeSec, this.ship.x, this.#rules, this.terrain)) {
                this.#explode(entity.x, entity.y - entity.heightUnits / 2, GAME_CONFIG.smallExplosionUnits);
            }
        }
    }

    /** @param {number} dtSec */
    #updateBullets(dtSec) {
        const bullets = this.bullets.items;
        const rightEdge = this.cameraX + this.#viewWidth + GAME_CONFIG.bulletSizeUnits;
        for (let i = 0; i < bullets.length; i++) {
            const bullet = bullets[i];
            if (!bullet.active) continue;
            bullet.x += bullet.vx * dtSec;
            if (bullet.x > rightEdge || this.terrain.isSolid(bullet.x, bullet.y)) {
                bullet.active = false;
                continue;
            }
            const hit = this.#entityAt(bullet.x, bullet.y, bullet.size);
            if (hit) {
                bullet.active = false;
                this.#destroy(hit);
            }
        }
    }

    /**
     * A bomb that touches something destroys it. One that reaches the
     * rock explodes there and destroys every ground thing within the
     * blast radius, so a near miss still counts.
     * @param {number} dtSec
     */
    #updateBombs(dtSec) {
        const bombs = this.bombs.items;
        const gravity = this.#rules.bombGravityUnitsPerSec2;
        for (let i = 0; i < bombs.length; i++) {
            const bomb = bombs[i];
            if (!bomb.active) continue;
            bomb.vy += gravity * dtSec;
            bomb.x += bomb.vx * dtSec;
            bomb.y += bomb.vy * dtSec;
            if (bomb.y > this.#viewHeight) { bomb.active = false; continue; }

            const hit = this.#entityAt(bomb.x, bomb.y, bomb.size);
            if (hit) {
                bomb.active = false;
                this.#destroy(hit);
                continue;
            }
            if (this.terrain.isSolid(bomb.x, bomb.y)) {
                bomb.active = false;
                this.#explode(bomb.x, bomb.y, GAME_CONFIG.smallExplosionUnits);
                this.#blast(bomb.x, bomb.y, this.#rules.bombBlastUnits);
            }
        }
    }

    /** Rock, or anything in the cave, ends this life. */
    #checkShip() {
        const ship = this.ship;
        if (ship.touchesRock(this.terrain)) { this.#crash(); return; }

        const entities = this.entities;
        const end = this.#windowEnd();
        for (let i = this.#windowStart; i < entities.length; i++) {
            const entity = entities[i];
            if (entity.x > end) break;
            if (!entity.isAlive) continue;
            if (entity.overlaps(ship.x, ship.y, SHIP_SIZE.widthUnits, SHIP_SIZE.heightUnits)) {
                this.#destroy(entity);
                this.#crash();
                return;
            }
        }
    }

    /** @param {number} dtSec */
    #updateExplosions(dtSec) {
        const explosions = this.explosions.items;
        for (let i = 0; i < explosions.length; i++) {
            const explosion = explosions[i];
            if (!explosion.active) continue;
            explosion.ageSec += dtSec;
            if (explosion.ageSec >= GAME_CONFIG.explosionLifeSec) explosion.active = false;
        }
    }

    // ── What happens to things ───────────────────────────────────────

    /**
     * The first living entity at the point, if any.
     * @param {number} x
     * @param {number} y
     * @param {number} marginUnits
     * @returns {Entity | null}
     */
    #entityAt(x, y, marginUnits) {
        const entities = this.entities;
        const end = this.#windowEnd();
        for (let i = this.#windowStart; i < entities.length; i++) {
            const entity = entities[i];
            if (entity.x > end) break;
            if (entity.isAlive && entity.contains(x, y, marginUnits)) return entity;
        }
        return null;
    }

    /**
     * Destroys every living ground thing whose centre is within the blast
     * radius (plus half its own size, so big things are easier to catch).
     * @param {number} x
     * @param {number} y
     * @param {number} radiusUnits
     */
    #blast(x, y, radiusUnits) {
        if (radiusUnits <= 0) return;
        const entities = this.entities;
        const end = this.#windowEnd();
        for (let i = this.#windowStart; i < entities.length; i++) {
            const entity = entities[i];
            if (entity.x > end) break;
            if (!entity.isAlive || !entity.isGround) continue;
            const reach = radiusUnits + Math.max(entity.widthUnits, entity.heightUnits) / 2;
            const dx = entity.x - x;
            const dy = entity.y - y;
            if (dx * dx + dy * dy <= reach * reach) this.#destroy(entity);
        }
    }

    /** @param {Entity} entity */
    #destroy(entity) {
        const scores = this.level.scores;
        switch (entity.type) {
            case EntityType.ROCKET:
                this.score += entity.state === EntityState.FLYING ? scores.rocketInFlight : scores.rocket;
                break;
            case EntityType.FUEL:
                this.score += scores.fuel;
                this.fuel = Math.min(this.#rules.fuelMax, this.fuel + this.#rules.fuelPerTank);
                break;
            case EntityType.TARGET:
                this.score += scores.target;
                break;
            case EntityType.MINE:
                this.score += scores.mine;
                break;
        }
        entity.state = EntityState.DEAD;
        this.#explode(entity.x, entity.y, GAME_CONFIG.smallExplosionUnits);
    }

    /**
     * @param {number} x
     * @param {number} y
     * @param {number} sizeUnits
     */
    #explode(x, y, sizeUnits) {
        this.explosions.spawn(x, y, 0, 0, sizeUnits);
    }

    #crash() {
        this.#explode(this.ship.x, this.ship.y, GAME_CONFIG.largeExplosionUnits);
        this.lives = Math.max(0, this.lives - 1);
        this.state = GameState.CRASHED;
        this.#crashTimerSec = this.#rules.crashPauseSec;
    }

    #afterCrash() {
        if (this.lives === 0) {
            this.state = GameState.GAME_OVER;
            return;
        }
        this.#respawn();
        this.state = GameState.PLAYING;
    }

    /**
     * Back to the last checkpoint passed (the first one at the start of the
     * level), with full fuel, no shots in the air, and everything from the
     * checkpoint on put back as the level placed it. Things already behind
     * the checkpoint stay as they were.
     */
    #respawn() {
        const checkpointX = this.terrain.columnX(this.level.checkpoints[this.#checkpointIndex]);
        this.cameraX = Math.max(0, Math.min(checkpointX, this.#maxCameraX));
        this.ship.placeAt(this.cameraX, this.terrain);
        this.fuel = this.#rules.fuelStart;
        this.bullets.clear();
        this.bombs.clear();
        this.#fireCooldownSec = 0;
        this.#bombCooldownSec = 0;

        const resetFrom = this.cameraX - GAME_CONFIG.behindCameraUnits;
        this.#windowStart = this.entities.length;
        for (let i = 0; i < this.entities.length; i++) {
            const entity = this.entities[i];
            if (entity.x < resetFrom) continue;
            if (i < this.#windowStart) this.#windowStart = i;
            entity.reset();
        }
    }
}
