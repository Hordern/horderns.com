// Gets the site ready to upload, in one go:
//
//   1. raises the release number (?v=N) on every page, so browsers fetch
//      the new CSS, JavaScript and images instead of their week-old cached
//      copies
//   2. checks every local CSS, JS and image URL in the pages carries that
//      number, and the homepage's import map lists every module at it
//   3. runs the tests
//   4. builds ../horderns-upload.zip from public/: index.html at the top
//      level, files 644, folders 755, no .DS_Store or other hidden files
//
//   node scripts/release.mjs            bump, check, test, zip
//   node scripts/release.mjs --no-bump  check, test, zip (a change with no
//                                       CSS, JS or images in it, like a
//                                       typo fix)
//
// Plain Node, no packages. The zip is made with the system's zip command.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdtempSync, cpSync, rmSync, chmodSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = join(ROOT, 'public');
const ZIP = join(ROOT, '..', 'horderns-upload.zip');
const SITE = 'https://horderns.com';
// The files the host caches for a week, so they carry ?v=N. Pages don't:
// the server sends them with Cache-Control: no-cache, so a browser always
// checks for a new page, and the page then names the new URLs.
const ASSET_EXTENSIONS = 'css|js|png|webp|jpe?g|gif|svg|ico|avif';
const VERSION_PATTERN = new RegExp(`(\\.(?:${ASSET_EXTENSIONS}))\\?v=(\\d+)`, 'g');
const ASSET_PATH = new RegExp(`\\.(?:${ASSET_EXTENSIONS})$`);

/** @param {string} dir @returns {string[]} */
function walk(dir) {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
    });
}

/** @param {string} message */
function fail(message) {
    console.error(`\nrelease: ${message}`);
    process.exit(1);
}

const pages = walk(PUBLIC).filter(path => path.endsWith('.html'));

/** The one release number every page shares. */
function currentVersion() {
    const versions = new Set();
    for (const page of pages) {
        for (const match of readFileSync(page, 'utf8').matchAll(VERSION_PATTERN)) versions.add(match[2]);
    }
    if (versions.size !== 1) fail(`pages disagree on the release number: ?v= ${[...versions].join(', ')}. Fix that first.`);
    return Number([...versions][0]);
}

/** Raises every ?v=N to N+1. Line endings and everything else are left alone. */
function bump(from) {
    const to = from + 1;
    for (const page of pages) {
        const text = readFileSync(page, 'utf8');
        const next = text.replace(VERSION_PATTERN, (_, extension) => `${extension}?v=${to}`);
        if (next !== text) writeFileSync(page, next);
    }
    console.log(`Release number ${from} -> ${to}`);
    return to;
}

/**
 * Every local asset URL in a page: the src, href and content attributes
 * (content for the sharing image, which has to be a full URL) and each
 * candidate in a srcset. HTML comments are skipped.
 * @param {string} html
 * @returns {string[]}
 */
function assetUrls(html) {
    const text = html.replace(/<!--[\s\S]*?-->/g, '');
    const values = [...text.matchAll(/\s(src|href|content|srcset)="([^"]*)"/g)].flatMap(([, name, value]) =>
        name === 'srcset' ? value.split(',').map(candidate => candidate.trim().split(/\s+/)[0]) : [value]);
    return values.filter(url => {
        const local = url.startsWith(SITE + '/') || (url.startsWith('/') && !url.startsWith('//'));
        return local && ASSET_PATH.test(url.split(/[?#]/)[0]);
    });
}

/** A new image or stylesheet without its ?v=N would be cached for a week. */
function checkAssetUrls(version) {
    const wrong = pages.flatMap(page => assetUrls(readFileSync(page, 'utf8'))
        .filter(url => !url.endsWith(`?v=${version}`))
        .map(url => `${relative(PUBLIC, page)}: ${url}`));
    if (wrong.length) fail(`end these URLs with ?v=${version}:\n  ${wrong.join('\n  ')}`);
    console.log(`Every CSS, JS and image URL carries ?v=${version}`);
}

/** Every module must be in the import map, at the current number. */
function checkImportMap(version) {
    const home = readFileSync(join(PUBLIC, 'index.html'), 'utf8');
    const block = home.match(/<script type="importmap">([\s\S]*?)<\/script>/);
    if (!block) fail('the homepage has no import map.');
    const map = JSON.parse(block[1]).imports;
    const modules = walk(join(PUBLIC, 'js'))
        .filter(path => /\.m?js$/.test(path) && relative(PUBLIC, path) !== join('js', 'main.js'))
        .map(path => '/' + relative(PUBLIC, path).split(/[\\/]/).join('/'));
    const missing = modules.filter(module => map[module] !== `${module}?v=${version}`);
    if (missing.length) fail(`add these to the import map in index.html:\n  ${missing.map(m => `"${m}": "${m}?v=${version}"`).join(',\n  ')}`);
    const extra = Object.keys(map).filter(key => !existsSync(join(PUBLIC, key)));
    if (extra.length) fail(`the import map lists files that don't exist: ${extra.join(', ')}`);
    console.log(`Import map lists all ${modules.length} modules`);
}

function runTests() {
    const result = spawnSync(process.execPath, ['--test', 'tests/*.test.mjs'], { cwd: ROOT, stdio: 'inherit' });
    if (result.status !== 0) fail('the tests failed, so no zip was built.');
}

/**
 * Copies public/ to a scratch folder, leaving out hidden files, sets plain
 * permissions, and zips the contents (not the folder), so index.html sits
 * at the top level of the zip, ready to unpack into the web folder.
 */
function buildZip() {
    const scratch = mkdtempSync(join(tmpdir(), 'horderns-release-'));
    const site = join(scratch, 'site');
    try {
        cpSync(PUBLIC, site, {
            recursive: true,
            filter: source => !source.split(/[\\/]/).pop().startsWith('.') || source === PUBLIC,
        });
        const setModes = dir => {
            chmodSync(dir, 0o755);
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) setModes(path);
                else chmodSync(path, 0o644);
            }
        };
        setModes(site);
        rmSync(ZIP, { force: true });
        const zip = spawnSync('zip', ['-qrX', ZIP, '.'], { cwd: site, stdio: 'inherit' });
        if (zip.status !== 0) fail('zip failed. Is the zip command installed?');
        const listing = spawnSync('unzip', ['-Z1', ZIP], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
        if (!listing.includes('index.html')) fail('index.html is not at the top of the zip.');
        if (listing.some(name => name.split('/').some(part => part.startsWith('.')))) fail('a hidden file got into the zip.');
        const fileCount = listing.filter(name => !name.endsWith('/')).length;
        console.log(`Built ${relative(ROOT, ZIP)}: ${fileCount} files`);
    } finally {
        rmSync(scratch, { recursive: true, force: true });
    }
}

const noBump = process.argv.includes('--no-bump');
const version = noBump ? currentVersion() : bump(currentVersion());
checkAssetUrls(version);
checkImportMap(version);
runTests();
buildZip();
