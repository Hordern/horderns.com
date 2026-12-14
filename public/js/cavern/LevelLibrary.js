// @ts-check
/**
 * Fetches level files. The page says where the levels are (a URL
 * relative to the page), so this code has no idea of the site's layout
 * and works the same packaged in a desktop app.
 *
 * Level files can be cached by browsers like the site's scripts, so they
 * are fetched with the same release number (?v=N) the scripts were
 * loaded with. The game page reads it from its own module URL.
 *
 * The editor's "Play test" hands its level to the game page through
 * localStorage, under PLAYTEST_STORAGE_KEY.
 */
import { parseLevel } from './Level.js';

export const PLAYTEST_STORAGE_KEY = 'cavern.playtest';
export const EDITOR_DRAFT_STORAGE_KEY = 'cavern.editor.draft';

/**
 * @typedef {{ file: string, url: URL }} LevelEntry
 */

/**
 * Reads the list of levels: { "levels": ["first.json", ...] }, with each
 * file relative to the list.
 * @param {string | URL} indexUrl
 * @param {string | null} release
 * @returns {Promise<LevelEntry[]>}
 */
export async function loadLevelList(indexUrl, release) {
    const url = new URL(indexUrl, document.baseURI);
    const data = await fetchJson(url, release);
    if (!data || !Array.isArray(data.levels) || !data.levels.every(/** @param {unknown} f */ f => typeof f === 'string')) {
        throw new Error(`${url.pathname} should be { "levels": ["file.json", ...] }`);
    }
    return data.levels.map(/** @param {string} file */ file => ({ file, url: new URL(file, url) }));
}

/**
 * @param {string | URL} url
 * @param {string | null} release
 * @returns {Promise<Readonly<import('./Level.js').LevelData>>}
 */
export async function loadLevel(url, release) {
    return parseLevel(await fetchJson(new URL(url, document.baseURI), release));
}

/**
 * The release number a module was loaded with, from its own URL
 * (import.meta.url), or null if it has none.
 * @param {string} moduleUrl
 */
export function releaseOf(moduleUrl) {
    return new URL(moduleUrl).searchParams.get('v');
}

/**
 * @param {URL} url
 * @param {string | null} release
 * @returns {Promise<any>}
 */
async function fetchJson(url, release) {
    const versioned = new URL(url);
    if (release) versioned.searchParams.set('v', release);
    const response = await fetch(versioned);
    if (!response.ok) throw new Error(`Couldn't load ${url.pathname} (${response.status})`);
    return response.json();
}
