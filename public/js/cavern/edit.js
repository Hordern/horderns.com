// @ts-check
/**
 * The map editor page's main(): finds the elements, picks the level to
 * start from (the draft saved in this browser, or else the first built-in
 * level, or else a blank one), makes the renderer and the editor, and
 * hands them to EditorPage. No editing logic lives here.
 *
 * The page says where the built-in levels are (data-levels) and where the
 * game page is (data-play), both relative to the page.
 */
import { readCavernPalette } from './cavernPalette.js';
import { CavernRenderer } from './CavernRenderer.js';
import { LevelEditor } from './LevelEditor.js';
import { EditorPage } from './EditorPage.js';
import { createBlankLevel } from './Level.js';
import { loadLevelList, loadLevel, releaseOf, EDITOR_DRAFT_STORAGE_KEY } from './LevelLibrary.js';

/**
 * @template {HTMLElement} T
 * @param {string} id
 * @returns {T}
 */
function byId(id) {
    const element = document.getElementById(id);
    if (!element) throw new Error(`The page is missing #${id}`);
    return /** @type {T} */ (element);
}

/**
 * The saved draft, if there is one and it still has the right shape. A
 * draft can be mid-edit and fail the game's checks (a rule out of range),
 * so only its structure has to be sound; the editor reports the rest.
 * @returns {import('./Level.js').LevelData | null}
 */
function readDraft() {
    try {
        const saved = localStorage.getItem(EDITOR_DRAFT_STORAGE_KEY);
        if (!saved) return null;
        const draft = JSON.parse(saved);
        const ok = draft && draft.terrain && Array.isArray(draft.terrain.floor) && Array.isArray(draft.terrain.ceiling)
            && Array.isArray(draft.entities) && Array.isArray(draft.checkpoints) && draft.rules && draft.scores && draft.view;
        return ok ? draft : null;
    } catch {
        return null;
    }
}

async function main() {
    const root = byId('editor');
    const fallback = byId('editor-fallback');
    try {
        const release = releaseOf(import.meta.url);
        const builtInLevels = await loadLevelList(root.dataset.levels ?? '../levels/index.json', release).catch(() => []);
        let start = readDraft();
        if (!start && builtInLevels.length) start = /** @type {import('./Level.js').LevelData} */ (await loadLevel(builtInLevels[0].url, release).catch(() => null));
        if (!start) start = createBlankLevel();

        const palette = readCavernPalette(document.documentElement);
        const canvas = /** @type {HTMLCanvasElement} */ (byId('editor-canvas'));
        const renderer = await CavernRenderer.create(canvas, palette);
        new EditorPage({
            stage: byId('editor-stage'),
            board: byId('editor-board'),
            scroll: byId('editor-scroll'),
            readout: byId('editor-readout'),
            status: byId('editor-status'),
            toolButtons: /** @type {NodeListOf<HTMLButtonElement>} */ (root.querySelectorAll('[data-tool]')),
            undo: byId('editor-undo'),
            redo: byId('editor-redo'),
            name: byId('editor-name'),
            columns: byId('editor-columns'),
            rules: byId('editor-rules'),
            scores: byId('editor-scores'),
            playtest: byId('editor-playtest'),
            download: byId('editor-download'),
            openFile: byId('editor-open-file'),
            builtIn: byId('editor-built-in'),
            openBuiltIn: byId('editor-open-built-in'),
            newLevel: byId('editor-new'),
        }, renderer, new LevelEditor(start), palette, {
            builtInLevels,
            release,
            playUrl: root.dataset.play ?? '../?playtest',
        });
        fallback.hidden = true;
        root.classList.add('is-ready');
    } catch (error) {
        console.error(error);
        fallback.textContent = error instanceof Error ? error.message : 'The editor couldn\'t start.';
        fallback.hidden = false;
    }
}

main();
