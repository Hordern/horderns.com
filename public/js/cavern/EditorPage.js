// @ts-check
/**
 * The map editor page: turns pointer drags, keys and form fields into
 * LevelEditor calls, and draws the level with the same renderer as the
 * game, plus a grid, the checkpoints and a cursor on top.
 *
 * Tools (the toolbar, or keys 1 to 8 while the map has focus):
 *   ceiling, floor   drag to paint the cave's edge at the pointer's height
 *   rocket, fuel, target, mine   click a column to place one (mines at
 *                    the pointer's height; the rest sit on the floor)
 *   checkpoint       click to add or remove one (the first can't go)
 *   erase            click or drag to remove things and checkpoints
 *
 * Scrolling: the slider under the map, the mouse wheel or trackpad, or the
 * left and right arrow keys (Home and End jump to the ends). Ctrl or Cmd+Z
 * undoes, and Shift+Ctrl+Z or Ctrl+Y redoes.
 *
 * There is no animation loop: the map is redrawn on the next animation
 * frame after something changes, and not at all otherwise.
 *
 * Work is saved in this browser as you go (localStorage), so a reload or a
 * play test loses nothing. Download writes a level file for the game.
 */
import { Edge } from './LevelEditor.js';
import { Terrain } from './Terrain.js';
import { Entity } from './Entity.js';
import {
    EntityType, RULE_FIELDS, SCORE_FIELDS, createBlankLevel, parseLevel, serializeLevel, LevelError,
} from './Level.js';
import { PLAYTEST_STORAGE_KEY, EDITOR_DRAFT_STORAGE_KEY, loadLevel } from './LevelLibrary.js';

export const Tool = Object.freeze({
    CEILING: 'ceiling',
    FLOOR: 'floor',
    ROCKET: EntityType.ROCKET,
    FUEL: EntityType.FUEL,
    TARGET: EntityType.TARGET,
    MINE: EntityType.MINE,
    CHECKPOINT: 'checkpoint',
    ERASE: 'erase',
});

/** Keys 1 to 8 choose tools in this order, matching the toolbar. */
const TOOL_ORDER = Object.freeze([Tool.CEILING, Tool.FLOOR, Tool.ROCKET, Tool.FUEL, Tool.TARGET, Tool.MINE, Tool.CHECKPOINT, Tool.ERASE]);
/** @type {ReadonlySet<string>} */
const ENTITY_TOOLS = new Set([Tool.ROCKET, Tool.FUEL, Tool.TARGET, Tool.MINE]);

const EDITOR_CONFIG = Object.freeze({
    /** The map's height as a share of its width, within the limits below. */
    heightShare: 0.5,
    minHeightPx: 240,
    maxHeightPx: 460,
    /** A grid line every this many columns. */
    gridEveryColumns: 10,
    /** Arrow keys scroll by this share of the visible width. */
    keyScrollShare: 0.25,
    /** Saving the draft waits for a pause in editing this long. */
    autosaveDelayMs: 400,
    /** Width of the default "New level", in columns. */
    newLevelColumns: 200,
});

/**
 * @typedef {{
 *   stage: HTMLElement,
 *   board: HTMLElement,
 *   scroll: HTMLInputElement,
 *   readout: HTMLElement,
 *   status: HTMLElement,
 *   toolButtons: Iterable<HTMLButtonElement>,
 *   undo: HTMLButtonElement,
 *   redo: HTMLButtonElement,
 *   name: HTMLInputElement,
 *   columns: HTMLInputElement,
 *   rules: HTMLElement,
 *   scores: HTMLElement,
 *   playtest: HTMLButtonElement,
 *   download: HTMLButtonElement,
 *   openFile: HTMLInputElement,
 *   builtIn: HTMLSelectElement,
 *   openBuiltIn: HTMLButtonElement,
 *   newLevel: HTMLButtonElement,
 * }} EditorElements
 *
 * @typedef {{
 *   builtInLevels: readonly import('./LevelLibrary.js').LevelEntry[],
 *   release: string | null,
 *   playUrl: string,
 * }} EditorOptions
 */

export class EditorPage {
    #el;
    #renderer;
    #editor;
    #options;
    #palette;
    #abort = new AbortController();
    #resizeObserver;

    /** @type {string} A Tool. */
    #tool = Tool.FLOOR;
    #cameraX = 0;
    #hoverCol = -1;
    #hoverY = 0;
    /** @type {{ pointerId: number, col: number, y: number } | null} */
    #drag = null;

    /** The revision last drawn and last saved; see LevelEditor.revision. */
    #drawnRevision = -1;
    #savedRevision = -1;
    #frameId = 0;
    #saveTimer = 0;
    /** @type {Terrain} */ #terrain;
    /** @type {Entity[]} */ #entities = [];
    /** @type {Map<string, HTMLInputElement>} */ #numberInputs = new Map();

    /**
     * @param {EditorElements} elements
     * @param {import('./CavernRenderer.js').CavernRenderer} renderer
     * @param {import('./LevelEditor.js').LevelEditor} editor
     * @param {import('./cavernPalette.js').CavernPalette} palette
     * @param {EditorOptions} options
     */
    constructor(elements, renderer, editor, palette, options) {
        this.#el = elements;
        this.#renderer = renderer;
        this.#editor = editor;
        this.#palette = palette;
        this.#options = options;
        this.#terrain = new Terrain(editor.level.terrain);

        this.#buildNumberFields(elements.rules, RULE_FIELDS, 'rule');
        this.#buildNumberFields(elements.scores, SCORE_FIELDS, 'score');
        for (const entry of options.builtInLevels) elements.builtIn.add(new Option(entry.file.replace(/\.json$/, ''), entry.url.href));

        this.#bindMap();
        this.#bindToolbar();
        this.#bindForm();
        this.#bindFiles();
        this.#resizeObserver = new ResizeObserver(() => this.#fit());
        this.#resizeObserver.observe(elements.stage);

        this.#selectTool(this.#tool);
        this.#syncForm();
        this.#fit();
    }

    /** Safe to call twice. */
    dispose() {
        this.#abort.abort();
        this.#resizeObserver.disconnect();
        cancelAnimationFrame(this.#frameId);
        clearTimeout(this.#saveTimer);
        this.#renderer.dispose();
    }

    // ── Wiring ───────────────────────────────────────────────────────

    #bindMap() {
        const board = this.#el.board;
        const signal = this.#abort.signal;
        board.addEventListener('pointerdown', event => this.#onPointerDown(event), { signal });
        board.addEventListener('pointermove', event => this.#onPointerMove(event), { signal });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
            board.addEventListener(type, () => { this.#drag = null; }, { signal });
        }
        board.addEventListener('pointerleave', () => { this.#hoverCol = -1; this.#requestDraw(); }, { signal });
        board.addEventListener('wheel', event => {
            const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
            if (delta === 0) return;
            event.preventDefault();
            this.#scrollTo(this.#cameraX + delta / this.#renderer.pixelsPerUnit);
        }, { signal, passive: false });
        board.addEventListener('keydown', event => this.#onKey(event), { signal });
        this.#el.scroll.addEventListener('input', () => this.#scrollTo(Number(this.#el.scroll.value)), { signal });
        window.addEventListener('resize', () => this.#fit(), { signal });
    }

    #bindToolbar() {
        const signal = this.#abort.signal;
        for (const button of this.#el.toolButtons) {
            button.addEventListener('click', () => this.#selectTool(button.dataset.tool ?? Tool.FLOOR), { signal });
        }
        this.#el.undo.addEventListener('click', () => { if (this.#editor.undo()) this.#afterBigChange(); }, { signal });
        this.#el.redo.addEventListener('click', () => { if (this.#editor.redo()) this.#afterBigChange(); }, { signal });
    }

    #bindForm() {
        const signal = this.#abort.signal;
        this.#el.name.addEventListener('focus', () => this.#editor.beginChange(), { signal });
        this.#el.name.addEventListener('input', () => { this.#editor.setName(this.#el.name.value); this.#changed(); }, { signal });
        this.#el.columns.addEventListener('change', () => {
            const value = Number(this.#el.columns.value);
            if (!Number.isFinite(value)) return;
            this.#editor.beginChange();
            this.#editor.setColumnCount(value);
            this.#afterBigChange();
        }, { signal });
    }

    #bindFiles() {
        const signal = this.#abort.signal;
        this.#el.playtest.addEventListener('click', () => this.#playTest(), { signal });
        this.#el.download.addEventListener('click', () => this.#download(), { signal });
        this.#el.newLevel.addEventListener('click', () => {
            this.#open(createBlankLevel(EDITOR_CONFIG.newLevelColumns), 'Started a new, empty level.');
        }, { signal });
        this.#el.openFile.addEventListener('change', async () => {
            const file = this.#el.openFile.files?.[0];
            this.#el.openFile.value = '';
            if (!file) return;
            try {
                this.#open(parseLevel(JSON.parse(await file.text())), `Opened ${file.name}.`);
            } catch (error) {
                this.#reportOpenError(file.name, error);
            }
        }, { signal });
        this.#el.openBuiltIn.addEventListener('click', async () => {
            const url = this.#el.builtIn.value;
            if (!url) return;
            try {
                this.#open(await loadLevel(url, this.#options.release), `Opened ${this.#el.builtIn.selectedOptions[0]?.text ?? 'the level'}.`);
            } catch (error) {
                this.#reportOpenError('that level', error);
            }
        }, { signal });
    }

    /**
     * One number input per rule or score, made from the same lists the
     * level checks use, so the form can never miss a setting.
     * @param {HTMLElement} container
     * @param {readonly import('./Level.js').NumberField[]} fields
     * @param {'rule' | 'score'} kind
     */
    #buildNumberFields(container, fields, kind) {
        const signal = this.#abort.signal;
        for (const field of fields) {
            const id = `editor-${kind}-${field.key}`;
            const label = document.createElement('label');
            label.className = 'editor-field';
            label.htmlFor = id;
            const text = document.createElement('span');
            text.textContent = field.label;
            const input = document.createElement('input');
            input.type = 'number';
            input.id = id;
            input.min = String(field.min);
            input.max = String(field.max);
            input.step = String(field.step);
            input.inputMode = 'decimal';
            label.append(text, input);
            container.append(label);
            this.#numberInputs.set(`${kind}:${field.key}`, input);

            input.addEventListener('focus', () => this.#editor.beginChange(), { signal });
            input.addEventListener('input', () => {
                const value = input.valueAsNumber;
                const valid = Number.isFinite(value) && value >= field.min && value <= field.max && (!field.integer || Number.isInteger(value));
                input.setAttribute('aria-invalid', String(!valid));
                if (!Number.isFinite(value)) return;
                if (kind === 'rule') this.#editor.setRule(field.key, value);
                else this.#editor.setScore(field.key, value);
                this.#changed();
            }, { signal });
        }
    }

    // ── Pointer and keys ─────────────────────────────────────────────

    /** @param {PointerEvent} event */
    #worldAt(event) {
        const rect = this.#el.board.getBoundingClientRect();
        const ppu = this.#renderer.pixelsPerUnit;
        const x = this.#cameraX + (event.clientX - rect.left) / ppu;
        const y = (event.clientY - rect.top) / ppu;
        return { col: this.#terrain.columnAt(x), y };
    }

    /** @param {PointerEvent} event */
    #onPointerDown(event) {
        if (event.button !== 0) return;
        event.preventDefault();
        this.#el.board.focus({ preventScroll: true });
        try {
            this.#el.board.setPointerCapture(event.pointerId);
        } catch {
            // The pointer may already be gone; painting still works
            // while it stays over the board.
        }
        const { col, y } = this.#worldAt(event);
        this.#drag = { pointerId: event.pointerId, col, y };
        this.#editor.beginChange();
        this.#applyTool(col, y, col, y);
    }

    /** @param {PointerEvent} event */
    #onPointerMove(event) {
        const { col, y } = this.#worldAt(event);
        this.#hoverCol = col;
        this.#hoverY = y;
        this.#el.readout.textContent = `column ${col} · height ${Math.round(y)}`;
        const drag = this.#drag;
        if (drag && drag.pointerId === event.pointerId && (this.#tool === Tool.CEILING || this.#tool === Tool.FLOOR || this.#tool === Tool.ERASE)) {
            this.#applyTool(drag.col, drag.y, col, y);
            drag.col = col;
            drag.y = y;
        }
        this.#requestDraw();
    }

    /**
     * @param {number} fromCol
     * @param {number} fromY
     * @param {number} col
     * @param {number} y
     */
    #applyTool(fromCol, fromY, col, y) {
        const editor = this.#editor;
        const tool = this.#tool;
        if (tool === Tool.CEILING) editor.paintLine(Edge.CEILING, fromCol, fromY, col, y);
        else if (tool === Tool.FLOOR) editor.paintLine(Edge.FLOOR, fromCol, fromY, col, y);
        else if (ENTITY_TOOLS.has(tool)) editor.placeEntity(tool, col, y);
        else if (tool === Tool.CHECKPOINT) { if (fromCol === col) editor.toggleCheckpoint(col); }
        else if (tool === Tool.ERASE) {
            const step = Math.sign(col - fromCol) || 1;
            for (let c = fromCol; c !== col + step; c += step) editor.erase(c);
        }
        this.#changed();
    }

    /** @param {KeyboardEvent} event */
    #onKey(event) {
        const command = event.ctrlKey || event.metaKey;
        if (command && event.code === 'KeyZ') {
            event.preventDefault();
            if (event.shiftKey ? this.#editor.redo() : this.#editor.undo()) this.#afterBigChange();
            return;
        }
        if (command && event.code === 'KeyY') {
            event.preventDefault();
            if (this.#editor.redo()) this.#afterBigChange();
            return;
        }
        if (command || event.altKey) return;
        const visible = this.#renderer.visibleWidthUnits;
        const scrollBy = visible * EDITOR_CONFIG.keyScrollShare;
        switch (event.code) {
            case 'ArrowLeft': this.#scrollTo(this.#cameraX - scrollBy); break;
            case 'ArrowRight': this.#scrollTo(this.#cameraX + scrollBy); break;
            case 'Home': this.#scrollTo(0); break;
            case 'End': this.#scrollTo(Infinity); break;
            default: {
                const index = Number(event.key) - 1;
                if (!(index >= 0 && index < TOOL_ORDER.length)) return;
                this.#selectTool(TOOL_ORDER[index]);
            }
        }
        event.preventDefault();
    }

    /** @param {string} tool */
    #selectTool(tool) {
        this.#tool = tool;
        for (const button of this.#el.toolButtons) button.setAttribute('aria-pressed', String(button.dataset.tool === tool));
        this.#el.board.dataset.tool = tool;
        this.#requestDraw();
    }

    /** @param {number} x */
    #scrollTo(x) {
        const max = Math.max(0, this.#terrain.lengthUnits - this.#renderer.visibleWidthUnits);
        this.#cameraX = Math.max(0, Math.min(max, x));
        this.#el.scroll.max = String(Math.round(max));
        this.#el.scroll.value = String(Math.round(this.#cameraX));
        this.#requestDraw();
    }

    // ── Files ────────────────────────────────────────────────────────

    /**
     * @param {Readonly<import('./Level.js').LevelData>} level
     * @param {string} message
     */
    #open(level, message) {
        this.#editor.replace(level);
        this.#afterBigChange();
        this.#scrollTo(0);
        this.#setStatus(message);
    }

    /**
     * @param {string} what
     * @param {unknown} error
     */
    #reportOpenError(what, error) {
        const detail = error instanceof LevelError ? error.problems.slice(0, 3).join('; ')
            : error instanceof SyntaxError ? 'it isn\'t valid JSON'
            : error instanceof Error ? error.message : String(error);
        this.#setStatus(`Couldn't open ${what}: ${detail}`, true);
    }

    #playTest() {
        const problems = this.#editor.problems();
        if (problems.length) {
            this.#setStatus(`Fix this before a play test: ${problems[0]}`, true);
            return;
        }
        this.#saveDraft();
        localStorage.setItem(PLAYTEST_STORAGE_KEY, serializeLevel(this.#editor.level));
        location.assign(this.#options.playUrl);
    }

    #download() {
        const problems = this.#editor.problems();
        const level = this.#editor.level;
        const blob = new Blob([serializeLevel(level)], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `${slug(level.name) || 'cavern-level'}.json`;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 0);
        this.#setStatus(problems.length
            ? `Downloaded, but the game won't load it yet: ${problems[0]}`
            : `Downloaded ${link.download}.`, problems.length > 0);
    }

    #saveDraft() {
        clearTimeout(this.#saveTimer);
        if (this.#savedRevision === this.#editor.revision) return;
        this.#savedRevision = this.#editor.revision;
        try {
            localStorage.setItem(EDITOR_DRAFT_STORAGE_KEY, serializeLevel(this.#editor.level));
        } catch {
            this.#setStatus('Couldn\'t save in this browser. Download the level to keep it.', true);
        }
    }

    // ── Keeping things in step ───────────────────────────────────────

    /** After an edit: redraw soon, save soon, and show any problems. */
    #changed() {
        this.#requestDraw();
        clearTimeout(this.#saveTimer);
        this.#saveTimer = window.setTimeout(() => this.#saveDraft(), EDITOR_CONFIG.autosaveDelayMs);
        const problems = this.#editor.problems();
        this.#setStatus(problems.length ? `${problems.length} to fix before it plays: ${problems[0]}` : 'Ready to play test. Saved in this browser as you go.', problems.length > 0);
        this.#el.undo.disabled = !this.#editor.canUndo;
        this.#el.redo.disabled = !this.#editor.canRedo;
    }

    /** After undo, redo, open or resize of the cave: the form may be stale too. */
    #afterBigChange() {
        this.#syncForm();
        this.#changed();
        this.#scrollTo(this.#cameraX);
    }

    #syncForm() {
        const level = this.#editor.level;
        this.#el.name.value = level.name;
        this.#el.columns.value = String(level.terrain.floor.length);
        for (const field of RULE_FIELDS) this.#setNumber(`rule:${field.key}`, level.rules[field.key]);
        for (const field of SCORE_FIELDS) this.#setNumber(`score:${field.key}`, level.scores[field.key]);
        this.#el.undo.disabled = !this.#editor.canUndo;
        this.#el.redo.disabled = !this.#editor.canRedo;
    }

    /**
     * @param {string} key
     * @param {number} value
     */
    #setNumber(key, value) {
        const input = this.#numberInputs.get(key);
        if (!input) return;
        input.value = String(value);
        input.removeAttribute('aria-invalid');
    }

    /**
     * @param {string} text
     * @param {boolean} [isProblem]
     */
    #setStatus(text, isProblem = false) {
        this.#el.status.textContent = text;
        this.#el.status.classList.toggle('is-problem', isProblem);
    }

    // ── Drawing ──────────────────────────────────────────────────────

    #fit() {
        const width = this.#el.stage.clientWidth;
        if (width === 0) return;
        const height = Math.round(Math.max(EDITOR_CONFIG.minHeightPx, Math.min(EDITOR_CONFIG.maxHeightPx, width * EDITOR_CONFIG.heightShare)));
        this.#renderer.resize(width, height, this.#editor.level.view.heightUnits);
        this.#drawnRevision = -1;
        this.#scrollTo(this.#cameraX);
    }

    #requestDraw() {
        if (this.#frameId) return;
        this.#frameId = requestAnimationFrame(() => {
            this.#frameId = 0;
            this.#draw();
        });
    }

    #draw() {
        const level = this.#editor.level;
        if (this.#drawnRevision !== this.#editor.revision) {
            this.#drawnRevision = this.#editor.revision;
            this.#terrain = new Terrain(level.terrain);
            this.#entities = level.entities.map(spec => new Entity(spec, this.#terrain));
            this.#renderer.showLevel(this.#terrain, this.#entities, level.view.heightUnits);
        }
        this.#drawOverlay();
        this.#renderer.drawEditor(this.#cameraX, this.#entities);
    }

    /**
     * The grid, checkpoints (the first, where the level starts, in the
     * highlight colour), the game's view at the start, and the cursor.
     */
    #drawOverlay() {
        const g = this.#renderer.overlay;
        const palette = this.#palette;
        const level = this.#editor.level;
        const terrain = this.#terrain;
        const height = level.view.heightUnits;
        const pixel = 1 / this.#renderer.pixelsPerUnit;
        const left = this.#cameraX;
        const right = left + this.#renderer.visibleWidthUnits;
        g.clear();

        const every = EDITOR_CONFIG.gridEveryColumns;
        const firstLine = Math.ceil(terrain.columnAt(left) / every) * every;
        for (let col = firstLine; col < terrain.columnCount && terrain.columnX(col) <= right; col += every) {
            const x = terrain.columnX(col);
            g.moveTo(x, 0).lineTo(x, height);
        }
        g.stroke({ width: pixel, color: palette.marker, alpha: 0.3 });

        level.checkpoints.forEach((col, index) => {
            const x = terrain.columnX(col);
            g.moveTo(x, 0).lineTo(x, height)
                .stroke({ width: 2 * pixel, color: index === 0 ? palette.highlight : palette.marker });
            g.poly([x, 4, x + 10, 8, x, 12]).fill({ color: index === 0 ? palette.highlight : palette.marker });
        });

        // Where the game's view sits when the level starts.
        const startX = terrain.columnX(level.checkpoints[0]);
        g.rect(startX, 0, level.view.widthUnits, height).stroke({ width: pixel, color: palette.highlight, alpha: 0.45 });

        if (this.#hoverCol >= 0) {
            const x = terrain.columnX(this.#hoverCol);
            const half = terrain.columnWidthUnits / 2;
            g.rect(x - half, 0, half * 2, height).fill({ color: palette.highlight, alpha: 0.12 });
            if (this.#tool === Tool.CEILING || this.#tool === Tool.FLOOR || this.#tool === Tool.MINE) {
                g.moveTo(x - 8, this.#hoverY).lineTo(x + 8, this.#hoverY).stroke({ width: 2 * pixel, color: palette.highlight });
            }
        }
    }
}

/**
 * A file name from a level name: "The Narrows!" -> "the-narrows".
 * @param {string} name
 */
function slug(name) {
    return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}
