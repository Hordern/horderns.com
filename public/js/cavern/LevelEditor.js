// @ts-check
/**
 * The map editor's model: a level being edited, and every change the
 * editor can make to it, with undo and redo.
 *
 * It keeps the level valid as it goes wherever that is cheap to do: the
 * cave never closes up (MIN_GAP_UNITS), heights stay inside the view, a
 * column holds at most one thing, mines stay inside the cave when the
 * walls move, and the first checkpoint can be moved but never removed.
 * What it can't keep valid while you type (a rule out of range, say) is
 * reported by problems(), which runs the same checks as loading a file.
 *
 * No DOM here, so the tests can drive it. EditorPage turns clicks and
 * form fields into these calls.
 *
 * Undo works in strokes: call beginChange() when a drag or edit starts,
 * and everything until the next beginChange() undoes as one step. A
 * stroke is saved as a JSON snapshot. That is wasteful next to storing
 * each change, but a level is small and this can't get out of step.
 */
import {
    MIN_GAP_UNITS, EntityType, isGroundType, cloneLevel, parseLevel, LevelError,
    RULE_FIELDS, SCORE_FIELDS, COLUMN_LIMITS,
} from './Level.js';

export const Edge = Object.freeze({ CEILING: 'ceiling', FLOOR: 'floor' });

/** Steps of undo kept. Older ones are dropped. */
const MAX_UNDO_STEPS = 100;

export class LevelEditor {
    /** @type {import('./Level.js').LevelData} */ #level;
    /** @type {string[]} */ #undo = [];
    /** @type {string[]} */ #redo = [];
    /** Bumped on every change, so a view can tell when to redraw. */
    revision = 0;

    /** @param {Readonly<import('./Level.js').LevelData>} level */
    constructor(level) {
        this.#level = cloneLevel(level);
    }

    /** The level as it stands. Read it; change it through the methods. */
    get level() { return /** @type {Readonly<import('./Level.js').LevelData>} */ (this.#level); }
    get columnCount() { return this.#level.terrain.floor.length; }
    get canUndo() { return this.#undo.length > 0; }
    get canRedo() { return this.#redo.length > 0; }

    /**
     * Replaces the whole level (opening a file, or New). Undoable.
     * @param {Readonly<import('./Level.js').LevelData>} level
     */
    replace(level) {
        this.beginChange();
        this.#level = cloneLevel(level);
        this.#changed();
    }

    /** Marks the start of one undoable step. */
    beginChange() {
        this.#undo.push(JSON.stringify(this.#level));
        if (this.#undo.length > MAX_UNDO_STEPS) this.#undo.shift();
        this.#redo.length = 0;
    }

    undo() {
        const previous = this.#undo.pop();
        if (previous === undefined) return false;
        this.#redo.push(JSON.stringify(this.#level));
        this.#level = JSON.parse(previous);
        this.#changed();
        return true;
    }

    redo() {
        const next = this.#redo.pop();
        if (next === undefined) return false;
        this.#undo.push(JSON.stringify(this.#level));
        this.#level = JSON.parse(next);
        this.#changed();
        return true;
    }

    // ── The cave ─────────────────────────────────────────────────────

    /**
     * Sets one column's ceiling or floor. The other edge is pushed out of
     * the way if they would get too close.
     * @param {string} edge  Edge.CEILING or Edge.FLOOR
     * @param {number} col
     * @param {number} y
     */
    setHeight(edge, col, y) {
        if (col < 0 || col >= this.columnCount) return;
        const terrain = this.#level.terrain;
        const height = this.#level.view.heightUnits;
        const value = Math.round(Math.max(0, Math.min(height, y)));
        if (edge === Edge.CEILING) {
            terrain.ceiling[col] = Math.min(value, height - MIN_GAP_UNITS);
            if (terrain.floor[col] - terrain.ceiling[col] < MIN_GAP_UNITS) terrain.floor[col] = terrain.ceiling[col] + MIN_GAP_UNITS;
        } else {
            terrain.floor[col] = Math.max(value, MIN_GAP_UNITS);
            if (terrain.floor[col] - terrain.ceiling[col] < MIN_GAP_UNITS) terrain.ceiling[col] = terrain.floor[col] - MIN_GAP_UNITS;
        }
        this.#keepMineInside(col);
        this.#changed();
    }

    /**
     * Paints heights along a line from one column to another, so a quick
     * drag that skips columns between two pointer events leaves no gaps.
     * @param {string} edge
     * @param {number} fromCol
     * @param {number} fromY
     * @param {number} toCol
     * @param {number} toY
     */
    paintLine(edge, fromCol, fromY, toCol, toY) {
        const steps = Math.abs(toCol - fromCol);
        if (steps === 0) { this.setHeight(edge, toCol, toY); return; }
        const direction = Math.sign(toCol - fromCol);
        for (let i = 0; i <= steps; i++) {
            this.setHeight(edge, fromCol + i * direction, fromY + (toY - fromY) * (i / steps));
        }
    }

    /**
     * Makes the cave longer or shorter. New columns copy the last one;
     * anything past a new, shorter end is removed.
     * @param {number} columns
     */
    setColumnCount(columns) {
        const count = Math.round(Math.max(2, Math.min(COLUMN_LIMITS.maxColumns, columns)));
        const terrain = this.#level.terrain;
        const last = terrain.floor.length - 1;
        while (terrain.floor.length < count) {
            terrain.ceiling.push(terrain.ceiling[last]);
            terrain.floor.push(terrain.floor[last]);
        }
        terrain.ceiling.length = count;
        terrain.floor.length = count;
        this.#level.entities = this.#level.entities.filter(entity => entity.col < count);
        const checkpoints = this.#level.checkpoints.filter(col => col < count);
        this.#level.checkpoints = checkpoints.length ? checkpoints : [0];
        this.#changed();
    }

    // ── Things in the cave ───────────────────────────────────────────

    /**
     * Puts something in a column, replacing whatever was there. Ground
     * things ignore y; a mine is kept inside the cave.
     * @param {string} type  an EntityType
     * @param {number} col
     * @param {number} y
     */
    placeEntity(type, col, y) {
        if (col < 0 || col >= this.columnCount) return;
        if (!/** @type {readonly string[]} */ (Object.values(EntityType)).includes(type)) return;
        this.#removeEntityAt(col);
        /** @type {import('./Level.js').EntitySpec} */
        const entity = isGroundType(type) ? { type, col } : { type, col, y: Math.round(y) };
        this.#level.entities.push(entity);
        this.#level.entities.sort((a, b) => a.col - b.col);
        this.#keepMineInside(col);
        this.#changed();
    }

    /**
     * Removes the thing and the checkpoint in a column. The first
     * checkpoint stays: every level needs somewhere to start.
     * @param {number} col
     */
    erase(col) {
        const removed = this.#removeEntityAt(col);
        const checkpoints = this.#level.checkpoints;
        const index = checkpoints.indexOf(col);
        const removedCheckpoint = index > 0;
        if (removedCheckpoint) checkpoints.splice(index, 1);
        if (removed || removedCheckpoint) this.#changed();
    }

    /** @param {number} col */
    entityAt(col) {
        return this.#level.entities.find(entity => entity.col === col) ?? null;
    }

    /**
     * Adds a checkpoint at a column, or removes it if there is one. A
     * column before the first checkpoint becomes the new start.
     * @param {number} col
     */
    toggleCheckpoint(col) {
        if (col < 0 || col >= this.columnCount) return;
        const checkpoints = this.#level.checkpoints;
        const index = checkpoints.indexOf(col);
        if (index > 0) checkpoints.splice(index, 1);
        else if (index === -1) checkpoints.push(col);
        else return;   // the first checkpoint stays
        checkpoints.sort((a, b) => a - b);
        this.#changed();
    }

    // ── Settings ─────────────────────────────────────────────────────

    /** @param {string} name */
    setName(name) {
        this.#level.name = name;
        this.#changed();
    }

    /**
     * Stored as given, even out of range, so typing isn't fought; the
     * checks in problems() report it.
     * @param {string} key
     * @param {number} value
     */
    setRule(key, value) {
        if (!RULE_FIELDS.some(field => field.key === key)) return;
        this.#level.rules[key] = value;
        this.#changed();
    }

    /**
     * @param {string} key
     * @param {number} value
     */
    setScore(key, value) {
        if (!SCORE_FIELDS.some(field => field.key === key)) return;
        this.#level.scores[key] = value;
        this.#changed();
    }

    /**
     * Everything that would stop the level loading in the game, or an
     * empty list if it's fine.
     * @returns {readonly string[]}
     */
    problems() {
        try {
            parseLevel(this.#level);
            return [];
        } catch (error) {
            if (error instanceof LevelError) return error.problems;
            throw error;
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────

    /** @param {number} col */
    #removeEntityAt(col) {
        const entities = this.#level.entities;
        const index = entities.findIndex(entity => entity.col === col);
        if (index === -1) return false;
        entities.splice(index, 1);
        return true;
    }

    /**
     * A mine is nudged back inside the cave if the walls moved past it.
     * @param {number} col
     */
    #keepMineInside(col) {
        const mine = this.#level.entities.find(entity => entity.col === col && entity.type === EntityType.MINE);
        if (!mine || mine.y === undefined) return;
        const { ceiling, floor } = this.#level.terrain;
        mine.y = Math.round(Math.max(ceiling[col] + 1, Math.min(floor[col] - 1, mine.y)));
    }

    #changed() {
        this.revision++;
    }
}
