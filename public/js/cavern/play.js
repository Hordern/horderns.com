// @ts-check
/**
 * The Cavern game page's main(): finds the page's elements, reads the
 * colours, loads the levels, makes the renderer and starts the game. No
 * game logic lives here.
 *
 * The page says where its levels are with data-levels on #cavern (a URL
 * relative to the page). With ?playtest in the address it plays the level
 * the editor left in localStorage instead.
 *
 * If anything fails (no WebGL or canvas, a broken level file), the board
 * says so in words and the rest of the page carries on.
 */
import { readCavernPalette } from './cavernPalette.js';
import { CavernRenderer } from './CavernRenderer.js';
import { CavernApp } from './CavernApp.js';
import { loadLevelList, loadLevel, releaseOf, PLAYTEST_STORAGE_KEY } from './LevelLibrary.js';
import { parseLevel } from './Level.js';

/**
 * @param {string} id
 * @returns {HTMLElement}
 */
function byId(id) {
    const element = document.getElementById(id);
    if (!element) throw new Error(`The page is missing #${id}`);
    return element;
}

/**
 * The levels to play: the editor's play-test level, or every level the
 * page lists, in order.
 * @param {HTMLElement} root
 * @param {boolean} playtest
 */
async function loadLevels(root, playtest) {
    if (playtest) {
        const saved = localStorage.getItem(PLAYTEST_STORAGE_KEY);
        if (!saved) throw new Error('There is no play-test level. Open the editor and choose Play test.');
        return [parseLevel(JSON.parse(saved))];
    }
    const release = releaseOf(import.meta.url);
    const list = await loadLevelList(root.dataset.levels ?? 'levels/index.json', release);
    return Promise.all(list.map(entry => loadLevel(entry.url, release)));
}

async function main() {
    const root = byId('cavern');
    const fallback = byId('cavern-fallback');
    const params = new URLSearchParams(location.search);
    const playtest = params.has('playtest');
    byId('cavern-editor-return').hidden = !playtest;

    try {
        const levels = await loadLevels(root, playtest);
        const canvas = /** @type {HTMLCanvasElement} */ (byId('cavern-canvas'));
        const renderer = await CavernRenderer.create(canvas, readCavernPalette(document.documentElement));
        const app = new CavernApp({
            stage: byId('cavern-stage'),
            board: byId('cavern-board'),
            touchButtons: root.querySelectorAll('[data-control]'),
            hud: {
                level: byId('cavern-level'),
                score: byId('cavern-score'),
                lives: byId('cavern-lives'),
                fuel: byId('cavern-fuel'),
                fuelFill: byId('cavern-fuel-fill'),
                message: byId('cavern-message'),
                messageTitle: byId('cavern-message-title'),
                messageHint: byId('cavern-message-hint'),
                stats: byId('cavern-stats'),
            },
        }, renderer, levels, {
            playtest,
            showStats: params.has('stats'),
            touch: matchMedia('(pointer: coarse)').matches,
        });
        fallback.hidden = true;
        root.classList.add('is-ready');
        app.start();
        byId('cavern-board').focus({ preventScroll: true });
    } catch (error) {
        console.error(error);
        fallback.textContent = error instanceof Error ? error.message : 'Cavern couldn\'t start.';
        fallback.hidden = false;
    }
}

main();
