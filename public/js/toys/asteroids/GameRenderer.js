// @ts-check
/**
 * Draws an AsteroidsGame onto a canvas. Reads the game, never changes it.
 *
 * Everything is outlines on a dark background: rocks in the toy colours
 * with a faint fill, the ship in the accent colour, bullets as small dots.
 * Score and wave sit in the top right, spare lives as mini ships in the top
 * left, and the instructions or "game over" are drawn over a dimmed board.
 *
 * All colours come from the palette; see-through versions use globalAlpha
 * rather than separate rgba() colours, so there is nothing to keep in step
 * with tokens.css.
 */
import { GameState } from './AsteroidsGame.js';

/** @typedef {import('../../core/palette.js').Palette} Palette */
/** @typedef {import('./AsteroidsGame.js').AsteroidsGame} AsteroidsGame */
/** @typedef {import('./Ship.js').Ship} Ship */

const RENDER_CONFIG = Object.freeze({
    rockLineWidthPx: 1.5,
    rockLineAlpha: 0.9,
    rockFillAlpha: 0.07,
    bulletRadiusPx: 2,

    shipLineWidthPx: 1.8,
    /** The ship blinks while invincible: visible for one period, hidden the next. */
    blinkPeriodMs: 80,
    flameLineWidthPx: 1.5,
    flameMinAlpha: 0.6,
    flameExtraAlpha: 0.4,
    /** The flame flickers between these lengths behind the ship. */
    flameBaseXPx: -14,
    flameFlickerPx: 8,

    lifeIconSpacingPx: 18,
    lifeIconLeftPx: 12,
    lifeIconTopPx: 13,
    lifeIconLineWidthPx: 1.2,
    lifeIconAlpha: 0.65,

    hudRightInsetPx: 12,
    scoreTopPx: 24,
    waveTopPx: 38,
    bestTopPx: 52,
    /** Informative text is drawn at full strength so it stays readable
        (at least 4.5:1) on the dark board; size does the ranking. */
    scoreAlpha: 0.9,
    waveAlpha: 1,
    bestAlpha: 1,
    hintAlpha: 1,

    overlayAlpha: 0.65,

    /** The start instructions sit below the ship, which waits in the middle.
        The first line's baseline is this far below the centre: clear of the
        ship's tail (8px) and a 12px-tall line of text, with room to spare. */
    instructionsTopPx: 44,
    instructionsLineSpacingPx: 18,
    /** Kept off the bottom edge on a very short board. */
    instructionsBottomMarginPx: 10,
});

/** The ship outline, pointing along +x: nose, back corners and a notch. */
const SHIP_OUTLINE = Object.freeze([[13, 0], [-8, 7], [-5, 0], [-8, -7]]);
/** A smaller copy for the lives counter. */
const LIFE_ICON_OUTLINE = Object.freeze([[7, 0], [-4, 3.5], [-2.5, 0], [-4, -3.5]]);
/** The flame's two back corners; the tip is added each frame. */
const FLAME_BACK_X_PX = -8;
const FLAME_HALF_WIDTH_PX = 5;

export class GameRenderer {
    /** @type {HTMLCanvasElement} */
    #canvas;
    /** @type {CanvasRenderingContext2D} */
    #context;
    /** @type {Palette} */
    #palette;
    /** Device pixels per CSS pixel; the game itself works in CSS pixels. */
    #pixelRatio = 1;

    /**
     * @param {HTMLCanvasElement} canvas
     * @param {Palette} palette
     */
    constructor(canvas, palette) {
        const context = canvas.getContext('2d');
        if (!context) throw new Error('GameRenderer needs a 2D canvas context.');
        this.#canvas = canvas;
        this.#context = context;
        this.#palette = palette;
    }

    /**
     * Sizes the canvas's backing store in device pixels, so lines stay
     * sharp on high-density screens. CSS stretches the canvas over the
     * board, and render() scales the drawing to match.
     * @param {number} widthPx  In CSS pixels.
     * @param {number} heightPx  In CSS pixels.
     * @param {number} pixelRatio
     */
    resize(widthPx, heightPx, pixelRatio) {
        this.#pixelRatio = pixelRatio;
        this.#canvas.width = Math.round(widthPx * pixelRatio);
        this.#canvas.height = Math.round(heightPx * pixelRatio);
    }

    /**
     * @param {AsteroidsGame} game
     * @param {number} nowMs  For blinking and flicker, which are purely visual.
     * @param {boolean} isTouch  Whether to show touch or keyboard instructions.
     */
    render(game, nowMs, isTouch) {
        const width = game.widthPx;
        const height = game.heightPx;
        if (!width) return;
        const context = this.#context;

        context.setTransform(this.#pixelRatio, 0, 0, this.#pixelRatio, 0, 0);
        context.globalAlpha = 1;
        context.fillStyle = this.#palette.gameBackground;
        context.fillRect(0, 0, width, height);

        this.#drawAsteroids(game);
        this.#drawBullets(game);
        if (game.ship) this.#drawShip(game.ship, game.state === GameState.PLAYING, nowMs);
        this.#drawLives(game.lives);
        this.#drawHud(game);
        if (game.state !== GameState.PLAYING) this.#drawOverlay(game, isTouch);
        context.globalAlpha = 1;
    }

    /** @param {AsteroidsGame} game */
    #drawAsteroids(game) {
        const c = RENDER_CONFIG;
        const context = this.#context;
        const colours = this.#palette.toys;
        context.lineWidth = c.rockLineWidthPx;

        for (const asteroid of game.asteroids) {
            const colour = colours[asteroid.colourIndex % colours.length];
            context.save();
            context.translate(asteroid.position.x, asteroid.position.y);
            context.rotate(asteroid.angleRad);
            context.beginPath();
            asteroid.outline.forEach((corner, i) => {
                if (i === 0) context.moveTo(corner.x, corner.y);
                else context.lineTo(corner.x, corner.y);
            });
            context.closePath();
            context.strokeStyle = colour;
            context.globalAlpha = c.rockLineAlpha;
            context.stroke();
            context.fillStyle = colour;
            context.globalAlpha = c.rockFillAlpha;
            context.fill();
            context.restore();
        }
        context.globalAlpha = 1;
    }

    /** @param {AsteroidsGame} game */
    #drawBullets(game) {
        const context = this.#context;
        context.fillStyle = this.#palette.gameFlame;
        for (const bullet of game.bullets) {
            context.beginPath();
            context.arc(bullet.position.x, bullet.position.y, RENDER_CONFIG.bulletRadiusPx, 0, Math.PI * 2);
            context.fill();
        }
    }

    /**
     * @param {Ship} ship
     * @param {boolean} isPlaying  The flame only shows during play.
     * @param {number} nowMs
     */
    #drawShip(ship, isPlaying, nowMs) {
        const c = RENDER_CONFIG;
        const blinkedOut = ship.isInvincible && Math.floor(nowMs / c.blinkPeriodMs) % 2 === 1;
        if (blinkedOut) return;

        const context = this.#context;
        context.save();
        context.translate(ship.position.x, ship.position.y);
        context.rotate(ship.angleRad);

        if (ship.isThrusting && isPlaying) {
            context.strokeStyle = this.#palette.gameFlame;
            context.lineWidth = c.flameLineWidthPx;
            context.globalAlpha = c.flameMinAlpha + Math.random() * c.flameExtraAlpha;
            context.beginPath();
            context.moveTo(FLAME_BACK_X_PX, FLAME_HALF_WIDTH_PX);
            context.lineTo(c.flameBaseXPx - Math.random() * c.flameFlickerPx, 0);
            context.lineTo(FLAME_BACK_X_PX, -FLAME_HALF_WIDTH_PX);
            context.stroke();
            context.globalAlpha = 1;
        }

        context.strokeStyle = this.#palette.gameShip;
        context.lineWidth = c.shipLineWidthPx;
        this.#tracePolygon(SHIP_OUTLINE);
        context.stroke();
        context.restore();
    }

    /** @param {number} lives */
    #drawLives(lives) {
        const c = RENDER_CONFIG;
        const context = this.#context;
        context.strokeStyle = this.#palette.gameShip;
        context.lineWidth = c.lifeIconLineWidthPx;
        context.globalAlpha = c.lifeIconAlpha;
        for (let i = 0; i < lives; i++) {
            context.save();
            context.translate(c.lifeIconLeftPx + i * c.lifeIconSpacingPx, c.lifeIconTopPx);
            context.rotate(-Math.PI / 2);
            this.#tracePolygon(LIFE_ICON_OUTLINE);
            context.stroke();
            context.restore();
        }
        context.globalAlpha = 1;
    }

    /** @param {AsteroidsGame} game */
    #drawHud(game) {
        const c = RENDER_CONFIG;
        const right = game.widthPx - c.hudRightInsetPx;
        this.#context.textAlign = 'right';
        this.#text(String(game.score), right, c.scoreTopPx, 18, true, this.#palette.gameText, c.scoreAlpha);
        if (game.wave > 1) {
            this.#text(`wave ${game.wave}`, right, c.waveTopPx, 10, false, this.#palette.gameMuted, c.waveAlpha);
        }
        if (game.highScore > 0 && game.state === GameState.PLAYING) {
            const top = game.wave > 1 ? c.bestTopPx : c.waveTopPx;
            this.#text(`best ${game.highScore}`, right, top, 9, false, this.#palette.gameMuted, c.bestAlpha);
        }
    }

    /**
     * The dimmed board with instructions before play, or the result after.
     * Offsets are from the middle of the board, in pixels.
     * @param {AsteroidsGame} game
     * @param {boolean} isTouch
     */
    #drawOverlay(game, isTouch) {
        const p = this.#palette;
        const context = this.#context;
        const midX = game.widthPx / 2;
        const midY = game.heightPx / 2;

        context.fillStyle = p.gameBackground;
        context.globalAlpha = RENDER_CONFIG.overlayAlpha;
        context.fillRect(0, 0, game.widthPx, game.heightPx);
        context.textAlign = 'center';

        if (game.state === GameState.DEAD) {
            this.#text('GAME OVER', midX, midY - 22, 15, true, p.gameShip, 1);
            this.#text(`score: ${game.score}`, midX, midY - 2, 13, false, p.gameText, 0.8);
            if (game.score === game.highScore && game.score > 0) {
                this.#text('new best!', midX, midY + 14, 10, false, p.gameFlame, 1);
            }
            const hint = isTouch ? 'tap to restart  ·  × to close' : 'any key to restart  ·  esc to close';
            this.#text(hint, midX, midY + 30, 10, false, p.gameMuted, RENDER_CONFIG.hintAlpha);
        } else if (isTouch) {
            const top = this.#instructionsTop(game, 2);
            const step = RENDER_CONFIG.instructionsLineSpacingPx;
            this.#text('tap to play', midX, top, 13, false, p.gameText, 0.85);
            this.#text('◀ ▶ turn   ▲ thrust   ● fire', midX, top + step, 10, false, p.gameMuted, 1);
        } else {
            const top = this.#instructionsTop(game, 3);
            const step = RENDER_CONFIG.instructionsLineSpacingPx;
            this.#text('← ↑ →   rotate & thrust', midX, top, 11, false, p.gameMuted, 1);
            this.#text('space   fire', midX, top + step, 11, false, p.gameMuted, 1);
            this.#text('esc to close', midX, top + step * 2, 9, false, p.gameMuted, RENDER_CONFIG.hintAlpha);
        }
        context.globalAlpha = 1;
    }

    /**
     * Where the first line of the start instructions goes: below the ship
     * in the middle, moved up only if the board is too short to fit them.
     * @param {AsteroidsGame} game
     * @param {number} lineCount
     * @returns {number}
     */
    #instructionsTop(game, lineCount) {
        const c = RENDER_CONFIG;
        const below = game.heightPx / 2 + c.instructionsTopPx;
        const lowest = game.heightPx - c.instructionsBottomMarginPx - (lineCount - 1) * c.instructionsLineSpacingPx;
        return Math.min(below, lowest);
    }

    /**
     * @param {string} text
     * @param {number} x
     * @param {number} y
     * @param {number} sizePx
     * @param {boolean} bold
     * @param {string} colour
     * @param {number} alpha
     */
    #text(text, x, y, sizePx, bold, colour, alpha) {
        const context = this.#context;
        context.font = `${bold ? 'bold ' : ''}${sizePx}px ${this.#palette.gameFont}`;
        context.fillStyle = colour;
        context.globalAlpha = alpha;
        context.fillText(text, x, y);
    }

    /** @param {ReadonlyArray<readonly number[]>} corners */
    #tracePolygon(corners) {
        const context = this.#context;
        context.beginPath();
        corners.forEach(([x, y], i) => {
            if (i === 0) context.moveTo(x, y);
            else context.lineTo(x, y);
        });
        context.closePath();
    }
}
