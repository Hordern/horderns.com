// Checks the built site as files: every local link and image points at
// something that exists, every image has a size and alt text, every page
// has its title, description and sharing tags, and every CSS, JS and image
// URL carries the one release number, with the import map in step (see
// "Releasing" in CLAUDE.md).
// Run with: node --test 'tests/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const SITE = 'https://horderns.com';
// Files the host caches for a week, so their URLs carry ?v=N. Pages are
// sent with Cache-Control: no-cache, so they don't need one.
const ASSET_PATH = /\.(?:css|js|png|webp|jpe?g|gif|svg|ico|avif)$/;

/** @param {string} dir @returns {string[]} */
function walk(dir) {
    return readdirSync(dir).flatMap(name => {
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path) : [path];
    });
}

const files = walk(PUBLIC);
const pages = files.filter(path => path.endsWith('.html'));
/** URL path of a page, such as /leadlens/. */
const urlOf = path => '/' + relative(PUBLIC, path).replace(/\\/g, '/').replace(/index\.html$/, '');
const read = path => readFileSync(path, 'utf8');

/**
 * Maps a URL found in a page to a file under public/, or null if it isn't
 * a local URL. Query strings and fragments are dropped; a trailing slash
 * means the folder's index.html.
 * @param {string} url
 * @param {string} pageUrl
 */
function localFile(url, pageUrl) {
    if (url.startsWith(SITE)) url = url.slice(SITE.length) || '/';
    if (/^(?:[a-z]+:|\/\/|#)/i.test(url)) return null;
    const path = posix.resolve(posix.dirname(pageUrl + 'x'), url.split(/[?#]/)[0]);
    return join(PUBLIC, path.endsWith('/') ? path + 'index.html' : path);
}

/** Every value of an attribute in some HTML, outside comments. */
function attributes(html, name) {
    const text = html.replace(/<!--[\s\S]*?-->/g, '');
    return [...text.matchAll(new RegExp(`\\s${name}="([^"]*)"`, 'g'))].map(match => match[1]);
}

/**
 * Every local CSS, JS and image URL in a page: src, href, content (the
 * sharing image is a full URL in a meta tag) and each srcset candidate.
 * @param {string} html
 */
function assetUrls(html) {
    const srcsets = attributes(html, 'srcset').flatMap(value =>
        value.split(',').map(candidate => candidate.trim().split(/\s+/)[0]));
    return [...attributes(html, 'src'), ...attributes(html, 'href'), ...attributes(html, 'content'), ...srcsets]
        .filter(url => url.startsWith(SITE + '/') || (url.startsWith('/') && !url.startsWith('//')))
        .filter(url => ASSET_PATH.test(url.split(/[?#]/)[0]));
}

const RELEASE = read(join(PUBLIC, 'index.html')).match(/main\.js\?v=(\d+)/)?.[1];

test('there are pages to check', () => {
    assert.ok(pages.length >= 6, `found ${pages.length} pages`);
});

for (const page of pages) {
    const html = read(page);
    const pageUrl = urlOf(page);

    test(`${pageUrl}: every local link, script, stylesheet and image exists`, () => {
        const urls = [...attributes(html, 'href'), ...attributes(html, 'src'), ...attributes(html, 'content')
            .filter(value => value.startsWith(SITE))];
        assert.ok(urls.length > 0);
        for (const url of urls) {
            const file = localFile(url, pageUrl);
            if (file) assert.ok(existsSync(file), `${url} -> missing ${relative(PUBLIC, file)}`);
        }
    });

    test(`${pageUrl}: every image has width, height and alt text`, () => {
        for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
            assert.match(tag, /\swidth="\d+"/, `no width: ${tag}`);
            assert.match(tag, /\sheight="\d+"/, `no height: ${tag}`);
            assert.match(tag, /\salt="[^"]+"/, `no alt text: ${tag}`);
        }
    });

    test(`${pageUrl}: has a title, description, canonical URL and sharing tags`, () => {
        assert.match(html, /<title>[^<]+<\/title>/);
        assert.match(html, /<meta name="description" content="[^"]+"/);
        assert.match(html, new RegExp(`<link rel="canonical" href="${SITE}${pageUrl}"`));
        for (const tag of ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt']) {
            assert.match(html, new RegExp(`<meta property="${tag}" content="[^"]+"`), tag);
        }
        assert.match(html, /<meta name="twitter:card" content="summary_large_image"/);
        assert.match(html, /<link rel="icon" href="\/favicon\.ico\?v=\d+"/);
    });

    test(`${pageUrl}: no inline styles or scripts`, () => {
        assert.doesNotMatch(html, /<style[\s>]/);
        assert.doesNotMatch(html, /\sstyle="/);
        assert.doesNotMatch(html, /\son[a-z]+="/);
        const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
        for (const [, attrs, body] of scripts) {
            if (attrs.includes('type="importmap"')) continue;
            assert.equal(body.trim(), '', 'scripts load from files');
        }
    });
}

test('every CSS, JS and image URL on every page carries the same release number', () => {
    assert.ok(RELEASE, 'main.js has no ?v=N on the homepage');
    let checked = 0;
    for (const page of pages) {
        for (const url of assetUrls(read(page))) {
            assert.ok(url.endsWith(`?v=${RELEASE}`), `${urlOf(page)}: ${url} should end with ?v=${RELEASE}`);
            checked++;
        }
    }
    // Stylesheets, scripts, icons, screenshots and the sharing image.
    assert.ok(checked > 40, `only found ${checked} asset URLs`);
});

test('no .mjs files in public/: the host would serve them with the wrong type', () => {
    // The web host sends .mjs files as application/octet-stream. Browsers
    // only run a module whose type is JavaScript, so an .mjs file there is
    // silently refused, and whatever imports it fails. (That is how the
    // lines once went missing from the live site.) .js is served properly.
    // Files outside public/, in scripts/ and tests/, never reach the host
    // and can stay .mjs.
    const mjs = files.filter(path => path.endsWith('.mjs')).map(path => relative(PUBLIC, path));
    assert.deepEqual(mjs, [], `rename to .js: ${mjs.join(', ')}`);
});

test('no .htaccess in public/: the live one is edited by hand', () => {
    // The web folder's .htaccess holds cPanel's own lines plus the caching
    // rule in server/htaccess-rules.conf. One uploaded from public/ would
    // replace all of that, so the rule is kept outside public/ instead.
    const found = files.filter(path => path.split(/[\\/]/).pop()?.toLowerCase() === '.htaccess')
        .map(path => relative(PUBLIC, path));
    assert.deepEqual(found, [], `remove ${found.join(', ')}; see server/htaccess-rules.conf`);
});

test('the import map lists every module, each at the current release number', () => {
    const home = read(join(PUBLIC, 'index.html'));
    const map = JSON.parse(home.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
    const version = home.match(/main\.js\?v=(\d+)/)[1];
    const modules = files
        .filter(path => /\.m?js$/.test(path) && !path.endsWith(join('js', 'main.js')))
        .map(path => '/' + relative(PUBLIC, path).replace(/\\/g, '/'));
    for (const module of modules) {
        assert.equal(map[module], `${module}?v=${version}`, `${module} is missing from the import map or out of date`);
    }
    for (const key of Object.keys(map)) {
        assert.ok(existsSync(join(PUBLIC, key)), `the import map lists ${key}, which doesn't exist`);
    }
});

test('the homepage links to every other page', () => {
    // A write-up nobody can reach from the homepage might as well not exist.
    const home = read(join(PUBLIC, 'index.html'));
    const linked = new Set(attributes(home, 'href'));
    for (const page of pages.map(urlOf).filter(url => url !== '/')) {
        assert.ok(linked.has(page), `nothing on the homepage links to ${page}`);
    }
});

test('the sitemap lists every page, and robots.txt points at it', () => {
    const sitemap = read(join(PUBLIC, 'sitemap.xml'));
    const listed = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1]);
    assert.deepEqual(listed.sort(), pages.map(page => SITE + urlOf(page)).sort());
    assert.match(read(join(PUBLIC, 'robots.txt')), new RegExp(`Sitemap: ${SITE}/sitemap.xml`));
});

test('the sharing image is 1200 by 630', () => {
    const png = readFileSync(join(PUBLIC, 'images', 'social.png'));
    // A PNG's size sits in its IHDR chunk, right after the 8-byte signature.
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
});

test('no stray files: nothing private or hidden in public/', () => {
    for (const path of files) {
        const name = path.split(/[\\/]/).pop();
        // macOS drops .DS_Store files everywhere; the release zip leaves them out.
        if (name === '.DS_Store') continue;
        assert.ok(!name.startsWith('.'), `hidden file ${relative(PUBLIC, path)}`);
        assert.ok(!/^(?:CLAUDE|NEXT|content)\.md$/.test(name), `private notes ${relative(PUBLIC, path)}`);
    }
});
