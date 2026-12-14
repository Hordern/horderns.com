// Checks each page's import map against the modules the page really loads.
//
// Why: the host caches JavaScript for a week, so every module URL carries
// the release number (?v=N). A relative import drops the query string,
// so each page has an import map that points every module's plain URL at
// its ?v=N URL. A module missing from the map would be loaded from a
// week-old cache. (See "Releasing" in CLAUDE.md.)
//
// How: start at each <script type="module" src> on a page, follow its
// imports (static, dynamic, and import(NAME_PATH) where NAME_PATH is a
// string constant in the same file), and resolve them the way the
// browser would: relative paths against the importing file, bare names
// like 'pixi.js' through the page's own map. Every module reached must be
// in the map at the current number; nothing else may be.
//
// Used by scripts/release.mjs and tests/site.test.mjs. Plain Node.
import { readFileSync, existsSync } from 'node:fs';
import { join, posix } from 'node:path';

const STATIC_IMPORT = /\b(?:import|export)\s+(?:[\w$*{}\s,]+\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC_IMPORT = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;
const DYNAMIC_IMPORT_BY_NAME = /\bimport\(\s*([A-Z][A-Z0-9_]*)\s*\)/g;

/**
 * The specifiers a module imports, ignoring comments (where JSDoc's
 * import('...') types live).
 * @param {string} source
 * @returns {string[]}
 */
export function importsOf(source) {
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    const found = new Set();
    for (const [, spec] of code.matchAll(STATIC_IMPORT)) found.add(spec);
    for (const [, spec] of code.matchAll(DYNAMIC_IMPORT)) found.add(spec);
    for (const [, name] of code.matchAll(DYNAMIC_IMPORT_BY_NAME)) {
        const constant = code.match(new RegExp(`\\bconst\\s+${name}\\s*=\\s*['"]([^'"]+)['"]`));
        if (constant) found.add(constant[1]);
    }
    return [...found];
}

/**
 * @param {string} html
 * @returns {Record<string, string> | null}
 */
export function importMapOf(html) {
    const block = html.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    return block ? JSON.parse(block[1]).imports ?? {} : null;
}

/**
 * Module scripts on a page, as site paths without their query.
 * @param {string} html
 */
export function entryScriptsOf(html) {
    return [...html.matchAll(/<script type="module" src="([^"?]+)(?:\?[^"]*)?"><\/script>/g)].map(m => m[1]);
}

/**
 * Every module an entry point can load, as a map of site path -> the
 * specifier it was first reached by (a path, or a bare name like
 * 'pixi.js'). The entry itself is left out.
 * @param {string} publicDir
 * @param {string} entry  site path, such as /js/main.js
 * @param {Record<string, string>} map  the page's import map
 * @param {string[]} problems  unresolvable imports are added here
 */
export function reachableModules(publicDir, entry, map, problems) {
    /** @type {Map<string, string>} */
    const reached = new Map();
    const queue = [entry];
    const seen = new Set([entry]);
    while (queue.length) {
        const from = /** @type {string} */ (queue.shift());
        const file = join(publicDir, from);
        if (!existsSync(file)) { problems.push(`${from} is imported but doesn't exist`); continue; }
        for (const spec of importsOf(readFileSync(file, 'utf8'))) {
            let path;
            if (spec.startsWith('./') || spec.startsWith('../') || spec.startsWith('/')) {
                path = posix.resolve(posix.dirname(from), spec.split('?')[0]);
            } else if (map[spec]) {
                path = map[spec].split('?')[0];
            } else {
                problems.push(`${from} imports '${spec}', which the page's import map doesn't name`);
                continue;
            }
            if (seen.has(path)) continue;
            seen.add(path);
            reached.set(path, spec.startsWith('.') || spec.startsWith('/') ? path : spec);
            queue.push(path);
        }
    }
    return reached;
}

/**
 * Checks one page. Returns what's wrong, as lines to show a person.
 * @param {string} publicDir
 * @param {string} pageName  for messages, such as cavern/index.html
 * @param {string} html
 * @param {string | number} version
 * @returns {string[]}
 */
export function checkPageImportMap(publicDir, pageName, html, version) {
    const entries = entryScriptsOf(html);
    if (entries.length === 0) return [];
    const map = importMapOf(html);
    if (!map) return [`${pageName} loads modules but has no import map`];

    /** @type {string[]} */
    const problems = [];
    /** @type {Map<string, string>} */
    const needed = new Map();
    for (const entry of entries) {
        for (const [path, key] of reachableModules(publicDir, entry, map, problems)) needed.set(path, key);
    }
    /** @type {string[]} */
    const missing = [];
    for (const [path, key] of needed) {
        if (map[key] !== `${path}?v=${version}`) missing.push(`"${key}": "${path}?v=${version}"`);
    }
    if (missing.length) problems.push(`${pageName}: add or fix these in the import map:\n  ${missing.join(',\n  ')}`);

    const neededKeys = new Set(needed.values());
    const extra = Object.keys(map).filter(key => !neededKeys.has(key));
    if (extra.length) problems.push(`${pageName}: the import map names modules the page never loads: ${extra.join(', ')}`);
    return problems;
}
