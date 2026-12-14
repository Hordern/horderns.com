// @ts-check
/**
 * The Cavern level format: what a level file must contain, how it is
 * checked, and how it is written back out.
 *
 * A level specifies everything the game needs: the view size, the cave's
 * ceiling and floor, where the checkpoints are, every rule the game plays
 * by (speeds, fuel, weapons, enemy behaviour) and what each thing scores.
 * Nothing is filled in from defaults when a file is loaded, so a level
 * file always says exactly how it plays. The defaults below are only used
 * by the editor when it makes a new level.
 *
 * The rule and score lists (RULE_FIELDS, SCORE_FIELDS) are the single
 * source for both the checks here and the editor's form, so a new rule is
 * added in one place.
 *
 * Coordinates are in "units", not pixels: x grows to the right along the
 * cave, y grows downwards from the top of the view. The renderer scales
 * units to whatever size the screen is.
 *
 * No DOM here: the game rules, the editor model and the Node tests all
 * use this file.
 */

/** Written into every level file, so a stray JSON file is caught early. */
export const LEVEL_FORMAT = 'cavern-level';
export const LEVEL_VERSION = 1;

/**
 * What can be placed in a level. Ground things sit on the floor; mines
 * float at a height the level gives them.
 */
export const EntityType = Object.freeze({
    ROCKET: 'rocket',
    FUEL: 'fuel',
    TARGET: 'target',
    MINE: 'mine',
});

/** @param {string} type */
export function isGroundType(type) {
    return type !== EntityType.MINE;
}

/**
 * The narrowest the cave may get, top to bottom. The ship is 7 units
 * tall, so this leaves room to fly but not much.
 */
export const MIN_GAP_UNITS = 20;

/**
 * @typedef {{
 *   key: string,
 *   label: string,
 *   min: number,
 *   max: number,
 *   step: number,
 *   integer?: boolean,
 *   defaultValue: number,
 * }} NumberField
 */

/**
 * Every rule a level must give, with the range the checks allow. Units
 * are in the key names: per second, units per second, units per second
 * squared (an acceleration).
 * @type {readonly NumberField[]}
 */
export const RULE_FIELDS = Object.freeze([
    { key: 'scrollUnitsPerSec',       label: 'Scroll speed',            min: 10,   max: 200,  step: 1,    defaultValue: 40 },
    { key: 'shipUnitsPerSec',         label: 'Ship speed',              min: 20,   max: 300,  step: 1,    defaultValue: 95 },
    { key: 'shipZoneUnits',           label: 'How far right the ship can fly', min: 40, max: 1000, step: 1, defaultValue: 240 },
    { key: 'lives',                   label: 'Lives',                   min: 1,    max: 9,    step: 1,    integer: true, defaultValue: 3 },
    { key: 'fuelMax',                 label: 'Fuel tank size',          min: 10,   max: 1000, step: 1,    defaultValue: 100 },
    { key: 'fuelStart',               label: 'Fuel at the start',       min: 1,    max: 1000, step: 1,    defaultValue: 100 },
    { key: 'fuelDrainPerSec',         label: 'Fuel used per second',    min: 0,    max: 50,   step: 0.1,  defaultValue: 3.5 },
    { key: 'fuelPerTank',             label: 'Fuel from each tank',     min: 0,    max: 1000, step: 1,    defaultValue: 25 },
    { key: 'sinkUnitsPerSec',         label: 'Sink speed with no fuel', min: 5,    max: 200,  step: 1,    defaultValue: 45 },
    { key: 'bulletUnitsPerSec',       label: 'Bullet speed',            min: 50,   max: 1000, step: 1,    defaultValue: 320 },
    { key: 'maxBullets',              label: 'Bullets on screen',       min: 1,    max: 20,   step: 1,    integer: true, defaultValue: 3 },
    { key: 'fireIntervalSec',         label: 'Time between shots',      min: 0.05, max: 2,    step: 0.01, defaultValue: 0.16 },
    { key: 'bombForwardUnitsPerSec',  label: 'Bomb forward speed',      min: 0,    max: 300,  step: 1,    defaultValue: 70 },
    { key: 'bombGravityUnitsPerSec2', label: 'Bomb gravity',            min: 10,   max: 2000, step: 1,    defaultValue: 300 },
    { key: 'maxBombs',                label: 'Bombs on screen',         min: 1,    max: 10,   step: 1,    integer: true, defaultValue: 2 },
    { key: 'bombIntervalSec',         label: 'Time between bombs',      min: 0.05, max: 3,    step: 0.01, defaultValue: 0.45 },
    { key: 'bombBlastUnits',          label: 'Bomb blast radius',       min: 0,    max: 80,   step: 1,    defaultValue: 14 },
    { key: 'rocketTriggerUnits',      label: 'Rocket launch distance',  min: 0,    max: 800,  step: 1,    defaultValue: 130 },
    { key: 'rocketUnitsPerSec',       label: 'Rocket speed',            min: 10,   max: 400,  step: 1,    defaultValue: 80 },
    { key: 'mineAmplitudeUnits',      label: 'Mine bob height',         min: 0,    max: 120,  step: 1,    defaultValue: 22 },
    { key: 'mineFrequencyHz',         label: 'Mine bobs per second',    min: 0,    max: 5,    step: 0.05, defaultValue: 0.45 },
    { key: 'crashPauseSec',           label: 'Pause after a crash',     min: 0.2,  max: 5,    step: 0.1,  defaultValue: 1.6 },
]);

/** @type {readonly NumberField[]} */
export const SCORE_FIELDS = Object.freeze([
    { key: 'rocket',         label: 'Rocket on the ground', min: 0, max: 100000, step: 10, integer: true, defaultValue: 50 },
    { key: 'rocketInFlight', label: 'Rocket in flight',     min: 0, max: 100000, step: 10, integer: true, defaultValue: 80 },
    { key: 'fuel',           label: 'Fuel tank',            min: 0, max: 100000, step: 10, integer: true, defaultValue: 150 },
    { key: 'target',         label: 'Target',               min: 0, max: 100000, step: 10, integer: true, defaultValue: 100 },
    { key: 'mine',           label: 'Mine',                 min: 0, max: 100000, step: 10, integer: true, defaultValue: 100 },
    { key: 'levelBonus',     label: 'Finishing the level',  min: 0, max: 100000, step: 10, integer: true, defaultValue: 500 },
]);

/** The game's window onto the cave, and the limits a level may set. */
export const VIEW_LIMITS = Object.freeze({
    minWidthUnits: 200, maxWidthUnits: 800,
    minHeightUnits: 120, maxHeightUnits: 480,
});
export const COLUMN_LIMITS = Object.freeze({
    minWidthUnits: 2, maxWidthUnits: 64,
    maxColumns: 5000,
});

/**
 * @typedef {{ type: string, col: number, y?: number }} EntitySpec
 *
 * @typedef {{
 *   format: string,
 *   version: number,
 *   name: string,
 *   view: { widthUnits: number, heightUnits: number },
 *   terrain: { columnWidthUnits: number, ceiling: number[], floor: number[] },
 *   checkpoints: number[],
 *   rules: Record<string, number>,
 *   scores: Record<string, number>,
 *   entities: EntitySpec[],
 * }} LevelData
 *
 * The plain shape of a level file. A parsed level has the same shape,
 * with every number checked, entities sorted along the cave and the whole
 * thing frozen. The editor works on an unfrozen copy.
 */

/** Thrown by parseLevel, with every problem found, not just the first. */
export class LevelError extends Error {
    /** @param {readonly string[]} problems */
    constructor(problems) {
        super(`This level has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n- ${problems.join('\n- ')}`);
        this.name = 'LevelError';
        /** @readonly */
        this.problems = problems;
    }
}

/**
 * Checks a level file (already through JSON.parse) and returns a frozen
 * copy that the game can trust. Throws a LevelError listing everything
 * wrong with it.
 * @param {unknown} input
 * @returns {Readonly<LevelData>}
 */
export function parseLevel(input) {
    /** @type {string[]} */
    const problems = [];
    const data = /** @type {any} */ (input);
    if (!isObject(data)) throw new LevelError(['the file is not a JSON object']);

    if (data.format !== LEVEL_FORMAT) problems.push(`"format" must be "${LEVEL_FORMAT}"`);
    if (data.version !== LEVEL_VERSION) problems.push(`"version" must be ${LEVEL_VERSION}`);
    if (typeof data.name !== 'string' || !data.name.trim()) problems.push('"name" must be some text');

    const view = checkView(data.view, problems);
    const terrain = checkTerrain(data.terrain, view, problems);
    const columns = terrain ? terrain.floor.length : 0;
    const checkpoints = checkCheckpoints(data.checkpoints, columns, problems);
    const rules = checkNumbers(data.rules, RULE_FIELDS, 'rules', problems);
    if (rules && rules.fuelStart > rules.fuelMax) problems.push('"rules.fuelStart" can\'t be more than "rules.fuelMax"');
    const scores = checkNumbers(data.scores, SCORE_FIELDS, 'scores', problems);
    const entities = terrain ? checkEntities(data.entities, terrain, problems) : [];

    if (terrain && view) {
        const lengthUnits = (columns - 1) * terrain.columnWidthUnits;
        if (lengthUnits < view.widthUnits * 2) problems.push(`the cave must be at least two views long (${view.widthUnits * 2} units); it is ${lengthUnits}`);
    }
    if (problems.length || !view || !terrain || !checkpoints || !rules || !scores) throw new LevelError(problems);

    return deepFreeze({
        format: LEVEL_FORMAT,
        version: LEVEL_VERSION,
        name: data.name.trim(),
        view,
        terrain,
        checkpoints,
        rules,
        scores,
        entities,
    });
}

/**
 * Writes a level as JSON that reads well and diffs well: one line per
 * setting, and the long height lists on one line each rather than one
 * number per line.
 * @param {Readonly<LevelData>} level
 * @returns {string}
 */
export function serializeLevel(level) {
    const ordered = {
        format: LEVEL_FORMAT,
        version: LEVEL_VERSION,
        name: level.name,
        view: level.view,
        terrain: {
            columnWidthUnits: level.terrain.columnWidthUnits,
            ceiling: '@@CEILING@@',
            floor: '@@FLOOR@@',
        },
        checkpoints: '@@CHECKPOINTS@@',
        rules: pick(level.rules, RULE_FIELDS),
        scores: pick(level.scores, SCORE_FIELDS),
        entities: '@@ENTITIES@@',
    };
    const entities = level.entities.length
        ? `[\n${level.entities.map(e => '    ' + JSON.stringify(e.y === undefined ? { type: e.type, col: e.col } : { type: e.type, col: e.col, y: e.y })).join(',\n')}\n  ]`
        : '[]';
    return JSON.stringify(ordered, null, 2)
        .replace('"@@CEILING@@"', JSON.stringify(level.terrain.ceiling))
        .replace('"@@FLOOR@@"', JSON.stringify(level.terrain.floor))
        .replace('"@@CHECKPOINTS@@"', JSON.stringify(level.checkpoints))
        .replace('"@@ENTITIES@@"', entities) + '\n';
}

/**
 * A plain, flat, empty cave, used by the editor's "New level". Every
 * rule and score starts at its default.
 * @param {number} columns
 * @returns {LevelData}
 */
export function createBlankLevel(columns = 200) {
    const view = { widthUnits: 400, heightUnits: 240 };
    return {
        format: LEVEL_FORMAT,
        version: LEVEL_VERSION,
        name: 'Untitled cave',
        view,
        terrain: {
            columnWidthUnits: 8,
            ceiling: new Array(columns).fill(30),
            floor: new Array(columns).fill(view.heightUnits - 30),
        },
        checkpoints: [0],
        rules: defaults(RULE_FIELDS),
        scores: defaults(SCORE_FIELDS),
        entities: [],
    };
}

/**
 * A deep, unfrozen copy that the editor can change.
 * @param {Readonly<LevelData>} level
 * @returns {LevelData}
 */
export function cloneLevel(level) {
    return JSON.parse(JSON.stringify(level));
}

// ── Checks ─────────────────────────────────────────────────────────────

/** @param {unknown} value @returns {value is Record<string, any>} */
function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** @param {unknown} value */
function isWholeNumber(value) {
    return typeof value === 'number' && Number.isInteger(value);
}

/**
 * @param {any} view
 * @param {string[]} problems
 */
function checkView(view, problems) {
    if (!isObject(view)) { problems.push('"view" must be an object'); return null; }
    const { widthUnits, heightUnits } = view;
    let ok = true;
    if (!isWholeNumber(widthUnits) || widthUnits < VIEW_LIMITS.minWidthUnits || widthUnits > VIEW_LIMITS.maxWidthUnits) {
        problems.push(`"view.widthUnits" must be a whole number from ${VIEW_LIMITS.minWidthUnits} to ${VIEW_LIMITS.maxWidthUnits}`);
        ok = false;
    }
    if (!isWholeNumber(heightUnits) || heightUnits < VIEW_LIMITS.minHeightUnits || heightUnits > VIEW_LIMITS.maxHeightUnits) {
        problems.push(`"view.heightUnits" must be a whole number from ${VIEW_LIMITS.minHeightUnits} to ${VIEW_LIMITS.maxHeightUnits}`);
        ok = false;
    }
    return ok ? { widthUnits, heightUnits } : null;
}

/**
 * The ceiling and floor are lists of heights, one per column. Column i
 * sits at x = i * columnWidthUnits, and the cave's edge is a straight
 * line from one column to the next.
 * @param {any} terrain
 * @param {{ widthUnits: number, heightUnits: number } | null} view
 * @param {string[]} problems
 */
function checkTerrain(terrain, view, problems) {
    if (!isObject(terrain)) { problems.push('"terrain" must be an object'); return null; }
    const { columnWidthUnits, ceiling, floor } = terrain;
    if (!isWholeNumber(columnWidthUnits) || columnWidthUnits < COLUMN_LIMITS.minWidthUnits || columnWidthUnits > COLUMN_LIMITS.maxWidthUnits) {
        problems.push(`"terrain.columnWidthUnits" must be a whole number from ${COLUMN_LIMITS.minWidthUnits} to ${COLUMN_LIMITS.maxWidthUnits}`);
        return null;
    }
    if (!Array.isArray(ceiling) || !Array.isArray(floor)) { problems.push('"terrain.ceiling" and "terrain.floor" must be lists of numbers'); return null; }
    if (ceiling.length !== floor.length) { problems.push('"terrain.ceiling" and "terrain.floor" must be the same length'); return null; }
    if (floor.length < 2 || floor.length > COLUMN_LIMITS.maxColumns) { problems.push(`a level needs from 2 to ${COLUMN_LIMITS.maxColumns} columns`); return null; }
    if (!view) return null;

    // Report at most a few bad columns; a broken file could have thousands.
    const MAX_REPORTED = 5;
    let reported = 0;
    for (let i = 0; i < floor.length && reported < MAX_REPORTED; i++) {
        const top = ceiling[i];
        const bottom = floor[i];
        if (typeof top !== 'number' || typeof bottom !== 'number' || !Number.isFinite(top) || !Number.isFinite(bottom)) {
            problems.push(`column ${i}: heights must be numbers`);
        } else if (top < 0 || bottom > view.heightUnits) {
            problems.push(`column ${i}: heights must be within the view (0 to ${view.heightUnits})`);
        } else if (bottom - top < MIN_GAP_UNITS) {
            problems.push(`column ${i}: the gap between ceiling and floor must be at least ${MIN_GAP_UNITS} units`);
        } else {
            continue;
        }
        reported++;
    }
    return reported ? null : { columnWidthUnits, ceiling: [...ceiling], floor: [...floor] };
}

/**
 * Checkpoints are column numbers. The first is where the level starts;
 * after a crash the ship comes back at the last one it passed.
 * @param {any} checkpoints
 * @param {number} columns
 * @param {string[]} problems
 */
function checkCheckpoints(checkpoints, columns, problems) {
    if (!Array.isArray(checkpoints) || checkpoints.length === 0) { problems.push('"checkpoints" must be a list with at least one column in it'); return null; }
    for (let i = 0; i < checkpoints.length; i++) {
        const col = checkpoints[i];
        if (!isWholeNumber(col) || col < 0 || (columns && col >= columns)) { problems.push(`checkpoint ${i} must be a column from 0 to ${Math.max(0, columns - 1)}`); return null; }
        if (i > 0 && col <= checkpoints[i - 1]) { problems.push('"checkpoints" must be in order along the cave, with no repeats'); return null; }
    }
    return [...checkpoints];
}

/**
 * @param {any} values
 * @param {readonly NumberField[]} fields
 * @param {string} name
 * @param {string[]} problems
 * @returns {Record<string, number> | null}
 */
function checkNumbers(values, fields, name, problems) {
    if (!isObject(values)) { problems.push(`"${name}" must be an object`); return null; }
    /** @type {Record<string, number>} */
    const result = {};
    let ok = true;
    for (const field of fields) {
        const value = values[field.key];
        const wholeOk = !field.integer || Number.isInteger(value);
        if (typeof value !== 'number' || !Number.isFinite(value) || value < field.min || value > field.max || !wholeOk) {
            problems.push(`"${name}.${field.key}" must be a ${field.integer ? 'whole ' : ''}number from ${field.min} to ${field.max}`);
            ok = false;
        } else {
            result[field.key] = value;
        }
    }
    const known = new Set(fields.map(field => field.key));
    for (const key of Object.keys(values)) {
        if (!known.has(key)) { problems.push(`"${name}.${key}" isn't a setting the game knows`); ok = false; }
    }
    return ok ? result : null;
}

/**
 * One thing per column at most, which keeps the editor's erase tool
 * simple. Mines need a height inside the cave; ground things must not
 * have one, because they sit on the floor wherever it is.
 * @param {any} entities
 * @param {{ ceiling: number[], floor: number[] }} terrain
 * @param {string[]} problems
 * @returns {EntitySpec[]}
 */
function checkEntities(entities, terrain, problems) {
    if (!Array.isArray(entities)) { problems.push('"entities" must be a list'); return []; }
    const types = new Set(Object.values(EntityType));
    const usedColumns = new Set();
    /** @type {EntitySpec[]} */
    const result = [];
    for (let i = 0; i < entities.length; i++) {
        const entity = entities[i];
        const where = `entity ${i}`;
        if (!isObject(entity) || !types.has(entity.type)) { problems.push(`${where}: "type" must be one of ${[...types].join(', ')}`); continue; }
        const { type, col, y } = entity;
        if (!isWholeNumber(col) || col < 0 || col >= terrain.floor.length) { problems.push(`${where}: "col" must be a column from 0 to ${terrain.floor.length - 1}`); continue; }
        if (usedColumns.has(col)) { problems.push(`${where}: column ${col} already has something in it`); continue; }
        usedColumns.add(col);
        if (isGroundType(type)) {
            if (y !== undefined) { problems.push(`${where}: a ${type} sits on the floor, so it has no "y"`); continue; }
            result.push({ type, col });
        } else {
            if (typeof y !== 'number' || y <= terrain.ceiling[col] || y >= terrain.floor[col]) {
                problems.push(`${where}: a mine needs a "y" between the ceiling (${terrain.ceiling[col]}) and floor (${terrain.floor[col]}) of column ${col}`);
                continue;
            }
            result.push({ type, col, y });
        }
    }
    // Sorted along the cave, so the game can walk them in order.
    return result.sort((a, b) => a.col - b.col);
}

// ── Small helpers ──────────────────────────────────────────────────────

/** @param {readonly NumberField[]} fields */
function defaults(fields) {
    /** @type {Record<string, number>} */
    const result = {};
    for (const field of fields) result[field.key] = field.defaultValue;
    return result;
}

/**
 * The fields in their listed order, so saved files always read the same.
 * @param {Record<string, number>} values
 * @param {readonly NumberField[]} fields
 */
function pick(values, fields) {
    /** @type {Record<string, number>} */
    const result = {};
    for (const field of fields) result[field.key] = values[field.key];
    return result;
}

/**
 * @template T
 * @param {T} value
 * @returns {T}
 */
function deepFreeze(value) {
    if (typeof value === 'object' && value !== null) {
        for (const inner of Object.values(value)) deepFreeze(inner);
        Object.freeze(value);
    }
    return value;
}
