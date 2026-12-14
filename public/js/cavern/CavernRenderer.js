// @ts-check
/**
 * Draws Cavern with PixiJS. The game page and the map editor both use it,
 * so a level looks the same in both.
 *
 * Pixi is used only to draw. It doesn't run the loop (GameLoop does) and
 * it doesn't handle input or hit testing (the rules do). Each frame the
 * game page calls drawGame(), which copies positions from the rules onto
 * sprites, and Pixi renders them in one pass.
 *
 * Where the time goes, and what keeps it low:
 * - Every shape (ship, rocket, fuel tank...) is drawn once into a texture
 *   at startup, so a frame is just sprites, which Pixi batches into very
 *   few draw calls.
 * - The cave walls are two big filled shapes built once per level. Moving
 *   the camera just moves the world container; nothing is rebuilt.
 * - There is one sprite per entity and per pool slot, made when a level
 *   loads. Frames only set x, y, visible, alpha and scale. Nothing is
 *   created or destroyed while playing.
 * - Sprites outside the view are hidden, so Pixi skips them.
 *
 * Units: the world container is scaled so one level unit becomes
 * #pixelsPerUnit CSS pixels; the view's full height always fits.
 */
import { autoDetectRenderer, Container, Graphics, Sprite } from 'pixi.js';
import { EntityType } from './Level.js';
import { EntityState } from './Entity.js';
import { GameState } from './CavernGame.js';

const RENDER_CONFIG = Object.freeze({
    /** Texture pixels per unit. 4 stays sharp up to big screens at 2x density. */
    textureResolution: 4,
    /** The sharpest the canvas is drawn; higher costs fill rate for little gain. */
    maxPixelRatio: 2,
    /** Width of the line along the cave's edge, in units. */
    rockEdgeUnits: 1.5,
    /** Sprites this far outside the view are still shown, so nothing pops in. */
    cullMarginUnits: 16,
    /** Radius of the blast ring texture, in units; blasts are scaled from it. */
    blastTextureUnits: 10,
    /** How fast the exhaust flickers, in radians per second. */
    flameFlickerRadPerSec: 40,
});

/**
 * @typedef {import('./cavernPalette.js').CavernPalette} CavernPalette
 * @typedef {import('pixi.js').Renderer} PixiRenderer
 * @typedef {import('pixi.js').Texture} PixiTexture
 * @typedef {Readonly<Record<string, PixiTexture>>} TextureSet
 */

export class CavernRenderer {
    /** @type {PixiRenderer} */ #renderer;
    #palette;
    #stage = new Container();
    /** Everything in level units; moved and scaled to make the camera. */
    #world = new Container();
    #terrain = new Graphics();
    #entityLayer = new Container();
    #shotLayer = new Container();
    /** For the editor's grid, markers and cursor. In world units. */
    #overlay = new Graphics();
    /** @type {TextureSet} */ #textures;
    #ship;
    #flame;
    /** @type {Sprite[]} One per entity, in the same order. */ #entitySprites = [];
    /** @type {Sprite[]} */ #bulletSprites = [];
    /** @type {Sprite[]} */ #bombSprites = [];
    /** @type {Sprite[]} */ #blastSprites = [];
    #pixelsPerUnit = 1;
    #viewHeightUnits = 240;
    #cssWidth = 0;

    /**
     * Pixi sets itself up asynchronously, so use this instead of `new`.
     * Prefers WebGL and falls back to Pixi's Canvas 2D renderer.
     * @param {HTMLCanvasElement} canvas
     * @param {CavernPalette} palette
     */
    static async create(canvas, palette) {
        const renderer = await autoDetectRenderer({
            canvas,
            preference: ['webgl', 'canvas'],
            antialias: true,
            background: palette.sky,
            resolution: Math.min(window.devicePixelRatio || 1, RENDER_CONFIG.maxPixelRatio),
            autoDensity: true,
            width: canvas.clientWidth || 400,
            height: canvas.clientHeight || 240,
        });
        return new CavernRenderer(renderer, palette);
    }

    /**
     * @param {PixiRenderer} renderer
     * @param {CavernPalette} palette
     */
    constructor(renderer, palette) {
        this.#renderer = renderer;
        this.#palette = palette;
        this.#textures = this.#makeTextures();
        this.#ship = this.#sprite('ship');
        this.#flame = this.#sprite('flame');
        this.#flame.anchor.set(1, 0.5);
        this.#world.addChild(this.#terrain, this.#entityLayer, this.#shotLayer, this.#flame, this.#ship, this.#overlay);
        this.#stage.addChild(this.#world);
    }

    /** How many units wide the canvas shows at its current size. */
    get visibleWidthUnits() { return this.#cssWidth / this.#pixelsPerUnit; }
    get pixelsPerUnit() { return this.#pixelsPerUnit; }
    /** The editor draws its grid and markers here, in world units. */
    get overlay() { return this.#overlay; }

    /**
     * Sizes the canvas (in CSS pixels) and scales the world so the view's
     * full height fits.
     * @param {number} cssWidth
     * @param {number} cssHeight
     * @param {number} viewHeightUnits
     */
    resize(cssWidth, cssHeight, viewHeightUnits) {
        this.#cssWidth = cssWidth;
        this.#viewHeightUnits = viewHeightUnits;
        this.#pixelsPerUnit = cssHeight / viewHeightUnits;
        this.#renderer.resize(cssWidth, cssHeight);
        this.#world.scale.set(this.#pixelsPerUnit);
    }

    /**
     * Builds the cave and one sprite per entity for a level. Call again
     * for a new level, or (in the editor) whenever the level changes.
     * @param {import('./Terrain.js').Terrain} terrain
     * @param {readonly import('./Entity.js').Entity[]} entities
     * @param {number} viewHeightUnits
     */
    showLevel(terrain, entities, viewHeightUnits) {
        this.#viewHeightUnits = viewHeightUnits;
        this.#drawTerrain(terrain, viewHeightUnits);
        for (const sprite of this.#entitySprites) sprite.destroy();
        this.#entitySprites = entities.map(entity => {
            const sprite = this.#sprite(entity.type);
            this.#entityLayer.addChild(sprite);
            return sprite;
        });
    }

    /**
     * Makes one sprite per pool slot. Call once per game.
     * @param {import('./CavernGame.js').CavernGame} game
     */
    attachPools(game) {
        for (const sprite of [...this.#bulletSprites, ...this.#bombSprites, ...this.#blastSprites]) sprite.destroy();
        /** @param {import('./BodyPool.js').BodyPool} pool @param {string} texture */
        const make = (pool, texture) => pool.items.map(() => {
            const sprite = this.#sprite(texture);
            sprite.visible = false;
            this.#shotLayer.addChild(sprite);
            return sprite;
        });
        this.#bulletSprites = make(game.bullets, 'shot');
        this.#bombSprites = make(game.bombs, 'bomb');
        this.#blastSprites = make(game.explosions, 'blast');
    }

    /**
     * Copies the game's state onto the sprites and draws a frame.
     * @param {import('./CavernGame.js').CavernGame} game
     */
    drawGame(game) {
        const cameraX = game.cameraX;
        this.#world.x = -cameraX * this.#pixelsPerUnit;
        const left = cameraX - RENDER_CONFIG.cullMarginUnits;
        const right = cameraX + this.visibleWidthUnits + RENDER_CONFIG.cullMarginUnits;

        const entities = game.entities;
        const sprites = this.#entitySprites;
        for (let i = 0; i < entities.length; i++) {
            const entity = entities[i];
            const sprite = sprites[i];
            const onScreen = entity.state !== EntityState.DEAD && entity.x > left && entity.x < right;
            sprite.visible = onScreen;
            if (onScreen) sprite.position.set(entity.x, entity.y);
        }

        this.#syncPool(game.bullets.items, this.#bulletSprites);
        this.#syncPool(game.bombs.items, this.#bombSprites);
        this.#syncBlasts(game.explosions.items, game.explosionLifeSec);

        const shipVisible = game.state === GameState.PLAYING || game.state === GameState.READY || game.state === GameState.LEVEL_DONE;
        this.#ship.visible = shipVisible;
        this.#flame.visible = shipVisible && game.fuel > 0;
        if (shipVisible) {
            const ship = game.ship;
            this.#ship.position.set(ship.x, ship.y);
            this.#flame.position.set(ship.x - 4, ship.y);
            const flicker = 0.8 + 0.2 * Math.sin(game.timeSec * RENDER_CONFIG.flameFlickerRadPerSec);
            this.#flame.scale.set((ship.thrust > 0 ? 1.3 : ship.thrust < 0 ? 0.6 : 1) * flicker, 1);
        }
        this.#renderer.render(this.#stage);
    }

    /**
     * Draws the level as placed, for the editor: every entity where it
     * starts, no ship. The editor draws its own markers on the overlay.
     * @param {number} cameraX
     * @param {readonly import('./Entity.js').Entity[]} entities
     */
    drawEditor(cameraX, entities) {
        this.#world.x = -cameraX * this.#pixelsPerUnit;
        this.#ship.visible = false;
        this.#flame.visible = false;
        for (let i = 0; i < entities.length; i++) {
            const sprite = this.#entitySprites[i];
            sprite.visible = true;
            sprite.position.set(entities[i].x, entities[i].y);
        }
        this.#renderer.render(this.#stage);
    }

    /** Safe to call twice. */
    dispose() {
        if (!this.#renderer) return;
        this.#stage.destroy({ children: true });
        for (const texture of Object.values(this.#textures)) texture.destroy(true);
        this.#renderer.destroy();
        // @ts-ignore: marks this renderer as gone, so a second call does nothing
        this.#renderer = null;
    }

    // ── Building ─────────────────────────────────────────────────────

    /**
     * The cave's ceiling and floor as two filled shapes, each with a line
     * along its edge. The edges are straight lines between columns, the
     * same lines Terrain uses for hit testing.
     * @param {import('./Terrain.js').Terrain} terrain
     * @param {number} viewHeightUnits
     */
    #drawTerrain(terrain, viewHeightUnits) {
        const g = this.#terrain;
        const palette = this.#palette;
        const columns = terrain.columnCount;
        const length = terrain.lengthUnits;
        /** @type {number[]} */ const ceiling = [];
        /** @type {number[]} */ const floor = [];
        for (let col = 0; col < columns; col++) {
            const x = terrain.columnX(col);
            ceiling.push(x, terrain.ceilingAt(x));
            floor.push(x, terrain.floorAt(x));
        }
        g.clear();
        g.poly([0, 0, ...ceiling, length, 0]).fill({ color: palette.rock });
        g.poly([0, viewHeightUnits, ...floor, length, viewHeightUnits]).fill({ color: palette.rock });
        const edge = { width: RENDER_CONFIG.rockEdgeUnits, color: palette.rockEdge, join: /** @type {const} */ ('round') };
        g.poly(ceiling, false).stroke(edge);
        g.poly(floor, false).stroke(edge);
    }

    /**
     * Draws each shape once into a texture. Shapes are centred on (0, 0)
     * and sized to match the hit boxes in Ship.js and Entity.js.
     * @returns {TextureSet}
     */
    #makeTextures() {
        const palette = this.#palette;
        /** @type {Record<string, (g: Graphics) => void>} */
        const shapes = {
            ship: g => g.poly([7, 0, -7, -3.5, -4, 0, -7, 3.5]).fill({ color: palette.ship }),
            flame: g => g.poly([0, -1.6, -6, 0, 0, 1.6]).fill({ color: palette.flame }),
            [EntityType.ROCKET]: g => g
                .rect(-2, -5, 4, 11).fill({ color: palette.rocket })
                .poly([-2, -5, 0, -7, 2, -5]).fill({ color: palette.rocket })
                .poly([-3, 7, -2, 2, -2, 7]).fill({ color: palette.rocket })
                .poly([3, 7, 2, 2, 2, 7]).fill({ color: palette.rocket }),
            [EntityType.FUEL]: g => g
                .roundRect(-7, -6, 14, 12, 2).fill({ color: palette.fuel })
                .rect(-7, -1, 14, 2).fill({ color: palette.sky }),
            [EntityType.TARGET]: g => g
                .roundRect(-7, 1, 14, 4, 1).fill({ color: palette.target })
                .circle(0, 1, 4).fill({ color: palette.target })
                .rect(-0.5, -5, 1, 3).fill({ color: palette.target }),
            [EntityType.MINE]: g => g.poly(starPoints(8, 5, 3)).fill({ color: palette.mine }),
            shot: g => g.rect(-2, -0.6, 4, 1.2).fill({ color: palette.shot }),
            bomb: g => g.circle(0, 0, 2.5).fill({ color: palette.bomb }),
            blast: g => g.circle(0, 0, RENDER_CONFIG.blastTextureUnits).stroke({ width: 2, color: palette.blast }),
        };
        /** @type {Record<string, PixiTexture>} */
        const textures = {};
        for (const [name, draw] of Object.entries(shapes)) {
            const g = new Graphics();
            draw(g);
            textures[name] = this.#renderer.generateTexture({ target: g, resolution: RENDER_CONFIG.textureResolution, antialias: true });
            g.destroy();
        }
        return Object.freeze(textures);
    }

    /**
     * A sprite of a named texture, centred, sized in units (the texture's
     * pixels are textureResolution per unit).
     * @param {string} name
     */
    #sprite(name) {
        const sprite = new Sprite(this.#textures[name]);
        sprite.anchor.set(0.5);
        sprite.scale.set(1);
        return sprite;
    }

    /**
     * @param {readonly import('./BodyPool.js').Body[]} bodies
     * @param {Sprite[]} sprites
     */
    #syncPool(bodies, sprites) {
        for (let i = 0; i < bodies.length; i++) {
            const body = bodies[i];
            const sprite = sprites[i];
            sprite.visible = body.active;
            if (body.active) sprite.position.set(body.x, body.y);
        }
    }

    /**
     * A blast is a ring that grows from a third of its size to full size
     * and fades out over its life.
     * @param {readonly import('./BodyPool.js').Body[]} bodies
     * @param {number} lifeSec
     */
    #syncBlasts(bodies, lifeSec) {
        for (let i = 0; i < bodies.length; i++) {
            const body = bodies[i];
            const sprite = this.#blastSprites[i];
            sprite.visible = body.active;
            if (!body.active) continue;
            const t = body.ageSec / lifeSec;
            sprite.position.set(body.x, body.y);
            sprite.scale.set((body.size * (0.35 + 0.65 * t)) / RENDER_CONFIG.blastTextureUnits);
            sprite.alpha = 1 - t;
        }
    }
}

/**
 * Corner points of a star (a spiky mine), alternating outer and inner
 * radius, as a flat [x, y, x, y...] list.
 * @param {number} spikes
 * @param {number} outer
 * @param {number} inner
 */
function starPoints(spikes, outer, inner) {
    const points = [];
    for (let i = 0; i < spikes * 2; i++) {
        const angle = (i / (spikes * 2)) * Math.PI * 2;
        const radius = i % 2 === 0 ? outer : inner;
        points.push(Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
    return points;
}
