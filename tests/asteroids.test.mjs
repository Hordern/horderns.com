// Tests for the Asteroids rules. AsteroidsGame never touches the DOM or the
// clock, so it runs here with nothing but numbers. Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsteroidsGame, GameState, GAME_CONFIG } from '../public/js/toys/asteroids/AsteroidsGame.js';
import { ASTEROID_KINDS, AsteroidSize } from '../public/js/toys/asteroids/Asteroid.js';

const WIDTH = 800;
const HEIGHT = 600;
const STEP = 1 / 60;

/** @returns {{ left: boolean, right: boolean, thrust: boolean, fire: boolean }} */
const controls = (held = {}) => ({ left: false, right: false, thrust: false, fire: false, ...held });

/** A game in play, with every rock parked motionless in a far corner. */
function quietGame() {
    const game = new AsteroidsGame(5);
    game.reset(WIDTH, HEIGHT);
    game.play();
    for (const rock of game.asteroids) {
        rock.position.set(5, 5);
        rock.velocity.set(0, 0);
    }
    return game;
}

/** @param {AsteroidsGame} game */
function assertAllInside(game) {
    const things = [game.ship, ...game.asteroids, ...game.bullets].filter(Boolean);
    for (const thing of things) {
        assert.ok(thing.position.x >= 0 && thing.position.x < game.widthPx, `x ${thing.position.x} outside 0..${game.widthPx}`);
        assert.ok(thing.position.y >= 0 && thing.position.y < game.heightPx, `y ${thing.position.y} outside 0..${game.heightPx}`);
    }
}

test('a new game waits, with the ship in the middle and the first wave clear of it', () => {
    const game = new AsteroidsGame(5);
    game.reset(WIDTH, HEIGHT);
    assert.equal(game.state, GameState.WAITING);
    assert.equal(game.lives, GAME_CONFIG.startingLives);
    assert.equal(game.score, 0);
    assert.equal(game.asteroids.length, GAME_CONFIG.baseRocksPerWave + 1);
    assert.deepEqual([game.ship.position.x, game.ship.position.y], [WIDTH / 2, HEIGHT / 2]);
    for (const rock of game.asteroids) {
        const distance = Math.hypot(rock.position.x - WIDTH / 2, rock.position.y - HEIGHT / 2);
        assert.ok(distance >= GAME_CONFIG.spawnClearRadiusPx);
    }
});

test('nothing moves until play starts', () => {
    const game = new AsteroidsGame(5);
    game.reset(WIDTH, HEIGHT);
    const before = game.asteroids.map(rock => rock.position.x);
    game.update(1, controls({ thrust: true }));
    assert.deepEqual(game.asteroids.map(rock => rock.position.x), before);
    assert.equal(game.ship.position.y, HEIGHT / 2);
});

test('turning follows the controls at the configured rate', () => {
    const game = quietGame();
    const start = game.ship.angleRad;
    game.update(0.5, controls({ left: true }));
    assert.ok(Math.abs(game.ship.angleRad - (start - GAME_CONFIG.turnRadPerSec * 0.5)) < 1e-9);
    game.update(0.5, controls({ right: true }));
    assert.ok(Math.abs(game.ship.angleRad - start) < 1e-9);
});

test('thrust moves the ship the way it points, and speed is capped', () => {
    const game = quietGame();
    for (let i = 0; i < 30; i++) game.update(STEP, controls({ thrust: true }));
    // The ship starts pointing up, and canvas y grows downwards.
    assert.ok(game.ship.position.y < HEIGHT / 2, 'moved up');
    assert.ok(Math.abs(game.ship.position.x - WIDTH / 2) < 1e-6, 'did not drift sideways');
    for (let i = 0; i < 600; i++) game.update(STEP, controls({ thrust: true }));
    assert.ok(game.ship.velocity.length() <= GAME_CONFIG.maxShipSpeedPxPerSec + 1e-6);
});

test('movement depends on time, not on how many steps it is split into', () => {
    const coarse = quietGame();
    const fine = quietGame();
    coarse.ship.velocity.set(120, 0);
    fine.ship.velocity.set(120, 0);
    coarse.update(0.1, controls());
    for (let i = 0; i < 10; i++) fine.update(0.01, controls());
    assert.ok(Math.abs(coarse.ship.position.x - fine.ship.position.x) < 0.5);
});

test('the ship, rocks and bullets wrap around the edges', () => {
    const game = quietGame();
    game.ship.position.set(WIDTH - 1, 2);
    game.ship.velocity.set(300, -300);
    const rock = game.asteroids[0];
    rock.position.set(1, HEIGHT - 1);
    rock.velocity.set(-120, 120);
    game.update(0.05, controls({ fire: true }));
    assert.ok(game.ship.position.x < 50, 'ship came back on the left');
    assert.ok(game.ship.position.y > HEIGHT - 50, 'ship came back at the bottom');
    assert.ok(rock.position.x > WIDTH - 50, 'rock came back on the right');
    assert.ok(rock.position.y < 50, 'rock came back at the top');
    assertAllInside(game);
});

test('a bullet breaks a large rock into two medium ones and scores it', () => {
    const game = quietGame();
    const target = game.asteroids[0];
    target.position.set(WIDTH / 2, HEIGHT / 2 - 50); // straight ahead of the ship's nose
    const rocksBefore = game.asteroids.length;
    game.update(STEP, controls({ fire: true }));
    assert.equal(game.score, ASTEROID_KINDS[AsteroidSize.LARGE].points);
    assert.equal(game.highScore, game.score);
    assert.equal(game.asteroids.length, rocksBefore + 1);
    assert.equal(game.asteroids.filter(rock => rock.size === AsteroidSize.MEDIUM).length, 2);
    assert.equal(game.bullets.length, 0, 'the bullet is used up');
});

test('holding fire shoots at a steady rate', () => {
    const game = quietGame();
    for (let i = 0; i < 60; i++) game.update(STEP, controls({ fire: true }));
    const expected = Math.ceil(1 / GAME_CONFIG.fireIntervalSec);
    assert.ok(Math.abs(game.bullets.length - expected) <= 1, `${game.bullets.length} bullets in a second`);
});

test('small rocks score the most and vanish', () => {
    const game = quietGame();
    // Shoot a large rock, then one of its medium pieces, to get a small one.
    game.asteroids[0].position.set(WIDTH / 2, HEIGHT / 2 - 50);
    game.update(STEP, controls({ fire: true }));
    const medium = game.asteroids.find(rock => rock.size === AsteroidSize.MEDIUM);
    for (const rock of game.asteroids) { rock.velocity.set(0, 0); if (rock !== medium) rock.position.set(5, 5); }
    medium.position.set(WIDTH / 2, HEIGHT / 2 - 40);
    for (let i = 0; i < 30; i++) game.update(STEP, controls({ fire: true }));
    const small = game.asteroids.find(rock => rock.size === AsteroidSize.SMALL);
    assert.ok(small, 'the medium rock split into small ones');
    for (const rock of game.asteroids) { rock.velocity.set(0, 0); if (rock !== small) rock.position.set(5, 5); }
    small.position.set(WIDTH / 2, HEIGHT / 2 - 35);
    const scoreBefore = game.score;
    const countBefore = game.asteroids.length;
    for (let i = 0; i < 30 && game.score === scoreBefore; i++) game.update(STEP, controls({ fire: true }));
    assert.equal(game.score - scoreBefore, ASTEROID_KINDS[AsteroidSize.SMALL].points);
    assert.equal(game.asteroids.length, countBefore - 1);
});

test('a rock hitting the ship costs a life, but not while it is invincible', () => {
    const game = quietGame();
    const rock = game.asteroids[0];
    rock.position.copy(game.ship.position);
    game.update(STEP, controls());
    assert.equal(game.lives, GAME_CONFIG.startingLives, 'just spawned, so safe');

    game.ship.invincibleSec = 0;
    game.update(STEP, controls());
    assert.equal(game.lives, GAME_CONFIG.startingLives - 1);
    assert.ok(game.ship.isInvincible, 'the new ship gets a grace period');
    assert.equal(game.state, GameState.PLAYING);
});

test('losing the last life ends the game, and play() restarts it keeping the best score', () => {
    const game = quietGame();
    game.asteroids[0].position.set(WIDTH / 2, HEIGHT / 2 - 50);
    game.update(STEP, controls({ fire: true }));
    const best = game.highScore;
    assert.ok(best > 0);

    for (let life = 0; life < GAME_CONFIG.startingLives; life++) {
        game.ship.invincibleSec = 0;
        game.asteroids[0].position.copy(game.ship.position);
        game.update(STEP, controls());
    }
    assert.equal(game.state, GameState.DEAD);
    game.update(1, controls({ thrust: true }));
    assert.equal(game.state, GameState.DEAD, 'nothing happens once dead');

    game.play();
    assert.equal(game.state, GameState.PLAYING);
    assert.equal(game.score, 0);
    assert.equal(game.lives, GAME_CONFIG.startingLives);
    assert.equal(game.wave, 1);
    assert.equal(game.highScore, best);
});

test('clearing every rock starts the next, bigger wave', () => {
    const game = quietGame();
    // Park one rock at a time in the line of fire until none are left.
    for (let guard = 0; guard < 200 && game.wave === 1; guard++) {
        for (const rock of game.asteroids) rock.velocity.set(0, 0);
        game.asteroids[0].position.set(WIDTH / 2, HEIGHT / 2 - 50);
        for (let i = 0; i < 20 && game.wave === 1; i++) game.update(STEP, controls({ fire: true }));
    }
    assert.equal(game.wave, 2);
    assert.equal(game.asteroids.length, GAME_CONFIG.baseRocksPerWave + 2);
});

test('resizing keeps the game, the score and relative positions, with everything inside', () => {
    const game = quietGame();
    game.asteroids[0].position.set(WIDTH / 2, HEIGHT / 2 - 50);
    game.update(STEP, controls({ fire: true }));
    for (const rock of game.asteroids) rock.position.set(600, 450);
    game.ship.position.set(200, 150);
    const score = game.score;

    // A phone turned from landscape to portrait.
    game.resize(300, 640);
    assert.equal(game.state, GameState.PLAYING);
    assert.equal(game.score, score);
    assert.equal(game.lives, GAME_CONFIG.startingLives);
    assert.equal(game.widthPx, 300);
    assert.equal(game.heightPx, 640);
    assert.ok(Math.abs(game.ship.position.x - 75) < 1e-9);
    assert.ok(Math.abs(game.ship.position.y - 160) < 1e-9);
    for (const rock of game.asteroids) {
        assert.ok(Math.abs(rock.position.x - 225) < 1e-9);
        assert.ok(Math.abs(rock.position.y - 480) < 1e-9);
    }
    assertAllInside(game);

    // An object sitting right on the far edge still ends up inside.
    game.ship.position.set(game.widthPx - 1e-9, game.heightPx - 1e-9);
    game.resize(1000, 1000);
    assertAllInside(game);

    // Nonsense sizes are ignored rather than collapsing the game.
    game.resize(0, 500);
    assert.equal(game.widthPx, 1000);
});
