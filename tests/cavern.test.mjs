// Cavern's rules, level format and editor model, tested in Node with no
// browser: none of these files touch the DOM or Pixi.
// Run with: node --test 'tests/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    parseLevel, serializeLevel, createBlankLevel, cloneLevel, LevelError, EntityType, MIN_GAP_UNITS,
} from '../public/js/cavern/Level.js';
import { Terrain } from '../public/js/cavern/Terrain.js';
import { CavernGame, GameState } from '../public/js/cavern/CavernGame.js';
import { EntityState } from '../public/js/cavern/Entity.js';
import { InputState } from '../public/js/cavern/InputState.js';
import { LevelEditor, Edge } from '../public/js/cavern/LevelEditor.js';

const LEVELS = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'cavern', 'levels');
const STEP_SEC = 1 / 120;

/**
 * A flat test cave: ceiling at 20, floor at 200, 120 columns of 8 units
 * (952 units long, so the camera can travel 552). Changes are applied to
 * a blank level before it is checked.
 * @param {(level: any) => void} [change]
 */
function makeLevel(change) {
    const level = createBlankLevel(120);
    level.terrain.ceiling.fill(20);
    level.terrain.floor.fill(200);
    change?.(level);
    return parseLevel(level);
}

/**
 * Runs the game for a while with the same input held.
 * @param {CavernGame} game
 * @param {InputState} input
 * @param {number} seconds
 */
function run(game, input, seconds) {
    const steps = Math.round(seconds / STEP_SEC);
    for (let i = 0; i < steps; i++) game.update(STEP_SEC, input);
}

/**
 * Runs the game until something is true, or fails after a time limit.
 * @param {CavernGame} game
 * @param {InputState} input
 * @param {() => boolean} until
 * @param {number} [maxSeconds]
 */
function runUntil(game, input, until, maxSeconds = 60) {
    for (let i = 0; i < maxSeconds / STEP_SEC; i++) {
        if (until()) return;
        game.update(STEP_SEC, input);
    }
    assert.fail(`still waiting after ${maxSeconds} seconds of play`);
}

/** @param {Partial<InputState>} [held] */
function holding(held = {}) {
    return Object.assign(new InputState(), held);
}

// ── Level files ──────────────────────────────────────────────────────

test('every built-in level loads, and saves back to exactly the same file', () => {
    const index = JSON.parse(readFileSync(join(LEVELS, 'index.json'), 'utf8'));
    assert.ok(index.levels.length >= 1);
    for (const file of index.levels) {
        const text = readFileSync(join(LEVELS, file), 'utf8');
        const level = parseLevel(JSON.parse(text));
        assert.equal(serializeLevel(level), text, `${file} isn't in the editor's format`);
    }
});

test('a level must give every rule and score; nothing is filled in', () => {
    const level = cloneLevel(makeLevel());
    delete level.rules.scrollUnitsPerSec;
    delete level.scores.mine;
    assert.throws(() => parseLevel(level), error => {
        assert.ok(error instanceof LevelError);
        assert.ok(error.problems.some(p => p.includes('rules.scrollUnitsPerSec')));
        assert.ok(error.problems.some(p => p.includes('scores.mine')));
        return true;
    });
});

test('parseLevel reports every problem at once, not just the first', () => {
    const level = cloneLevel(makeLevel());
    level.format = 'something-else';
    level.rules.lives = 2.5;
    level.rules.made_up = 1;
    level.checkpoints = [0, 50, 40];
    assert.throws(() => parseLevel(level), error => error instanceof LevelError && error.problems.length === 4);
});

test('the cave must stay open, inside the view, and long enough to play', () => {
    assert.throws(() => makeLevel(l => { l.terrain.floor[10] = l.terrain.ceiling[10] + MIN_GAP_UNITS - 1; }), /gap/);
    assert.throws(() => makeLevel(l => { l.terrain.floor[10] = 999; }), /within the view/);
    assert.throws(() => makeLevel(l => { l.terrain.ceiling.length = 40; l.terrain.floor.length = 40; }), /two views long/);
});

test('things in the cave: one per column, mines inside it, ground things with no height', () => {
    assert.throws(() => makeLevel(l => { l.entities = [{ type: 'rocket', col: 5 }, { type: 'fuel', col: 5 }]; }), /already has something/);
    assert.throws(() => makeLevel(l => { l.entities = [{ type: 'mine', col: 5, y: 10 }]; }), /between the ceiling/);
    assert.throws(() => makeLevel(l => { l.entities = [{ type: 'target', col: 5, y: 100 }]; }), /no "y"/);
    assert.throws(() => makeLevel(l => { l.entities = [{ type: 'dragon', col: 5 }]; }), /"type"/);
    const level = makeLevel(l => { l.entities = [{ type: 'fuel', col: 30 }, { type: 'rocket', col: 10 }]; });
    assert.deepEqual(level.entities.map(e => e.col), [10, 30], 'sorted along the cave');
    assert.ok(Object.isFrozen(level.entities[0]), 'a parsed level is frozen');
});

// ── Terrain ──────────────────────────────────────────────────────────

test('terrain heights are straight lines between columns', () => {
    const terrain = new Terrain({ columnWidthUnits: 10, ceiling: [0, 20, 20], floor: [100, 140, 140] });
    assert.equal(terrain.floorAt(0), 100);
    assert.equal(terrain.floorAt(5), 120);
    assert.equal(terrain.ceilingAt(5), 10);
    assert.equal(terrain.floorAt(-50), 100, 'before the start, the first column carries on');
    assert.equal(terrain.floorAt(999), 140, 'past the end, the last column carries on');
    assert.equal(terrain.isSolid(5, 121), true);
    assert.equal(terrain.isSolid(5, 119), false);
    assert.equal(terrain.isSolid(5, 9), true);
    assert.equal(terrain.columnAt(14), 1);
    assert.equal(terrain.lengthUnits, 20);
});

// ── The game ─────────────────────────────────────────────────────────

test('the game waits for start(), then scrolls the camera and carries the ship', () => {
    const game = new CavernGame(makeLevel());
    const shipX = game.ship.x;
    run(game, holding(), 1);
    assert.equal(game.state, GameState.READY);
    assert.equal(game.cameraX, 0);

    game.start();
    run(game, holding(), 1);
    assert.equal(game.state, GameState.PLAYING);
    assert.ok(Math.abs(game.cameraX - game.level.rules.scrollUnitsPerSec) < 0.01, `camera at ${game.cameraX}`);
    assert.ok(Math.abs(game.ship.x - (shipX + game.cameraX)) < 0.01, 'the ship moves with the camera');
});

test('the ship stays in its zone and inside the view', () => {
    const game = new CavernGame(makeLevel(l => { l.terrain.ceiling.fill(0); l.terrain.floor.fill(240); }));
    game.start();
    run(game, holding({ right: true, up: true }), 3);
    assert.ok(game.ship.x - game.cameraX <= game.level.rules.shipZoneUnits);
    assert.ok(game.ship.y >= 0);
    assert.equal(game.state, GameState.PLAYING);
    run(game, holding({ left: true }), 3);
    assert.ok(game.ship.x - game.cameraX > 0, 'never off the left edge');
});

test('fuel drains; with none left the ship sinks, can\'t climb, and crashes', () => {
    const game = new CavernGame(makeLevel(l => { l.rules.fuelStart = 2; l.rules.fuelDrainPerSec = 2; }));
    game.start();
    run(game, holding(), 1.01);
    assert.equal(game.fuel, 0);
    const y = game.ship.y;
    run(game, holding({ up: true }), 0.5);
    assert.ok(game.ship.y > y, 'sinking even while holding up');
    runUntil(game, holding({ up: true }), () => game.state !== GameState.PLAYING, 5);
    assert.equal(game.state, GameState.CRASHED);
    assert.equal(game.lives, game.level.rules.lives - 1);
});

test('after a crash the ship comes back at the last checkpoint with a full tank', () => {
    const game = new CavernGame(makeLevel(l => {
        l.checkpoints = [0, 20];
        l.rules.fuelStart = 50;
        l.rules.fuelDrainPerSec = 6;
    }));
    game.start();
    run(game, holding(), 4);   // past column 20 (160 units), fuel still in hand
    assert.ok(game.ship.x > 160);
    runUntil(game, holding(), () => game.state !== GameState.PLAYING);  // out of fuel, down into the floor
    assert.equal(game.state, GameState.CRASHED);
    runUntil(game, holding(), () => game.state === GameState.PLAYING, game.level.rules.crashPauseSec + 0.1);
    assert.equal(game.cameraX, 160);
    assert.equal(game.fuel, 50);
});

test('flying into rock costs a life; losing the last one ends the game', () => {
    // A wall of rock across the cave at column 30.
    const game = new CavernGame(makeLevel(l => {
        for (let c = 29; c <= 31; c++) { l.terrain.ceiling[c] = 20; l.terrain.floor[c] = 40; }
        l.rules.lives = 1;
    }));
    game.start();
    run(game, holding({ down: true }), 0.6);
    run(game, holding(), 10);
    assert.ok(game.state === GameState.CRASHED || game.state === GameState.GAME_OVER);
    run(game, holding(), game.level.rules.crashPauseSec + 0.1);
    assert.equal(game.state, GameState.GAME_OVER);
    assert.equal(game.lives, 0);
});

test('shooting a mine destroys it and scores; shots are limited on screen', () => {
    const game = new CavernGame(makeLevel(l => { l.entities = [{ type: 'mine', col: 40, y: 110 }]; l.rules.mineAmplitudeUnits = 0; }));
    game.ship.y = 110;
    game.start();
    run(game, holding({ fire: true }), 0.1);
    assert.ok(game.bullets.activeCount() <= game.level.rules.maxBullets);
    run(game, holding({ fire: true }), 3);
    assert.equal(game.entities[0].state, EntityState.DEAD);
    assert.equal(game.score, game.level.scores.mine);
});

test('a bomb that lands near a target destroys it', () => {
    const game = new CavernGame(makeLevel(l => { l.entities = [{ type: 'target', col: 30 }]; l.rules.bombBlastUnits = 30; }));
    game.start();
    // Drop bombs all the way along; one lands near the target.
    run(game, holding({ bomb: true }), 6);
    assert.equal(game.entities[0].state, EntityState.DEAD);
    assert.equal(game.score, game.level.scores.target);
});

test('hitting a fuel tank tops the fuel up, but not past a full tank', () => {
    const game = new CavernGame(makeLevel(l => {
        l.entities = [{ type: 'fuel', col: 30 }];
        l.rules.bombBlastUnits = 30;
        l.rules.fuelStart = 50;
        l.rules.fuelPerTank = 500;
    }));
    game.start();
    run(game, holding({ bomb: true }), 6);
    assert.equal(game.entities[0].state, EntityState.DEAD);
    assert.ok(game.fuel > 50 - 6 * game.level.rules.fuelDrainPerSec, `fuel ${game.fuel}`);
    assert.ok(game.fuel <= game.level.rules.fuelMax);
});

test('a rocket launches when the ship comes near, and dies at the ceiling', () => {
    const game = new CavernGame(makeLevel(l => { l.entities = [{ type: 'rocket', col: 60 }]; }));
    const rocket = game.entities[0];
    game.start();
    assert.equal(rocket.state, EntityState.WAITING);
    let launchedAt = -1;
    for (let i = 0; i < 120 * 12 && rocket.state !== EntityState.DEAD; i++) {
        game.update(STEP_SEC, holding());
        if (launchedAt < 0 && rocket.state === EntityState.FLYING) launchedAt = rocket.x - game.ship.x;
    }
    assert.ok(launchedAt > 0 && launchedAt <= game.level.rules.rocketTriggerUnits, `launched ${launchedAt} units ahead`);
    assert.equal(rocket.state, EntityState.DEAD);
    assert.ok(rocket.y < 60, 'it flew up to the ceiling');
    assert.equal(game.state, GameState.PLAYING, 'and the ship was never hit');
});

test('reaching the end of the cave finishes the level, with the bonus', () => {
    const game = new CavernGame(makeLevel(l => { l.terrain.ceiling.fill(0); l.terrain.floor.fill(240); l.rules.fuelDrainPerSec = 0; }));
    game.start();
    run(game, holding(), 30);
    assert.equal(game.state, GameState.LEVEL_DONE);
    assert.equal(game.score, game.level.scores.levelBonus);
    assert.equal(game.progress, 1);
});

test('the score and lives carry into the next level', () => {
    const game = new CavernGame(makeLevel(), { score: 1234, lives: 2 });
    assert.equal(game.score, 1234);
    assert.equal(game.lives, 2);
});

test('the same inputs always play out the same way', () => {
    const level = parseLevel(JSON.parse(readFileSync(join(LEVELS, 'first-descent.json'), 'utf8')));
    const play = () => {
        const game = new CavernGame(level);
        game.start();
        for (let i = 0; i < 120 * 40; i++) {
            const t = i / 120;
            game.update(STEP_SEC, holding({ fire: true, bomb: i % 90 < 10, up: Math.sin(t) > 0.3, down: Math.sin(t) < -0.3 }));
        }
        return [game.score, game.lives, game.cameraX, game.state].join(',');
    };
    assert.equal(play(), play());
});

// ── The editor's model ───────────────────────────────────────────────

test('editor: painting keeps the cave open and inside the view', () => {
    const editor = new LevelEditor(makeLevel());
    editor.setHeight(Edge.FLOOR, 5, 10);
    const { ceiling, floor } = editor.level.terrain;
    assert.ok(floor[5] - ceiling[5] >= MIN_GAP_UNITS);
    assert.ok(ceiling[5] >= 0);
    editor.setHeight(Edge.CEILING, 6, 999);
    assert.ok(floor[6] <= editor.level.view.heightUnits);
    assert.deepEqual(editor.problems(), []);
});

test('editor: a fast drag paints every column it skipped', () => {
    const editor = new LevelEditor(makeLevel());
    editor.paintLine(Edge.FLOOR, 10, 100, 20, 200);
    const floor = editor.level.terrain.floor;
    for (let c = 10; c <= 20; c++) assert.equal(floor[c], Math.round(100 + (c - 10) * 10));
});

test('editor: placing replaces, erasing removes, and the first checkpoint stays', () => {
    const editor = new LevelEditor(makeLevel());
    editor.placeEntity(EntityType.ROCKET, 30, 0);
    editor.placeEntity(EntityType.FUEL, 30, 0);
    assert.deepEqual(editor.level.entities, [{ type: 'fuel', col: 30 }]);
    editor.placeEntity(EntityType.MINE, 40, 5);
    assert.ok(editor.entityAt(40)?.y > 20, 'a mine placed in the rock is moved into the cave');

    editor.toggleCheckpoint(50);
    assert.deepEqual(editor.level.checkpoints, [0, 50]);
    editor.erase(50);
    editor.erase(0);
    assert.deepEqual(editor.level.checkpoints, [0]);
    editor.erase(30);
    assert.equal(editor.entityAt(30), null);
});

test('editor: moving the floor keeps a mine inside the cave', () => {
    const editor = new LevelEditor(makeLevel());
    editor.placeEntity(EntityType.MINE, 40, 190);
    editor.setHeight(Edge.FLOOR, 40, 120);
    assert.ok(editor.entityAt(40).y < 120);
    assert.deepEqual(editor.problems(), []);
});

test('editor: shortening the cave drops what was past the new end', () => {
    const editor = new LevelEditor(makeLevel());
    editor.placeEntity(EntityType.TARGET, 110, 0);
    editor.toggleCheckpoint(100);
    editor.setColumnCount(100);
    assert.equal(editor.columnCount, 100);
    assert.deepEqual(editor.level.entities, []);
    assert.deepEqual(editor.level.checkpoints, [0]);
});

test('editor: undo and redo work in whole strokes', () => {
    const editor = new LevelEditor(makeLevel());
    const before = serializeLevel(editor.level);
    editor.beginChange();
    editor.paintLine(Edge.CEILING, 10, 60, 30, 60);
    const after = serializeLevel(editor.level);
    assert.notEqual(after, before);
    assert.ok(editor.undo());
    assert.equal(serializeLevel(editor.level), before);
    assert.ok(editor.redo());
    assert.equal(serializeLevel(editor.level), after);
    assert.equal(editor.redo(), false);
});

test('editor: an out-of-range rule is kept while typing but reported', () => {
    const editor = new LevelEditor(makeLevel());
    editor.setRule('scrollUnitsPerSec', 5000);
    assert.equal(editor.level.rules.scrollUnitsPerSec, 5000);
    assert.ok(editor.problems().some(p => p.includes('scrollUnitsPerSec')));
    editor.setRule('not-a-rule', 1);
    assert.equal(editor.level.rules['not-a-rule'], undefined);
});
