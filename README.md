# horderns.com

My personal site: a few toys to fidget with, and write-ups of things I've built.

It's plain HTML, CSS and JavaScript. No framework, no build step, no `node_modules` folder quietly eating a gigabyte. You can view the source and it's actually the source.

## Run it

```bash
python3 -m http.server 8765 --directory public
```

Then open http://localhost:8765. The JavaScript uses ES modules, which browsers won't load from a file opened straight off disk, so it does need a server, even a tiny one.

## What's in here

- `public/` is the whole website, and the only folder that gets uploaded.
- `public/index.html` is the homepage. Each write-up has its own folder: `leadlens/`, `help-desk-warm-up/`, `fitness-dashboard/`, `printiq/` and `keeping-it-running/`. `cavern/` is a game with its own level editor.
- `public/images/` holds the screenshots, as WebP, and the sharing image. The LeadLens ones use invented companies.
- `public/css/tokens.css` holds every colour, size and spacing value. Change the pink there and the dot, the links and the boids all change with it.
- `tests/` and `scripts/` sit outside `public/`, so they never get uploaded.
- `public/js/` holds the toys, one class per file:
  - **Lines**: soft ribbons on springs that chase your mouse, then wander off by themselves when you stop paying attention. Drawn with WebGL via [OGL](https://github.com/oframe/ogl), a pinned copy of which lives in `public/js/vendor/ogl/` with its licence.
  - **Boids**: a little flock following Craig Reynolds' three rules (don't crowd, line up, stick together), plus one of mine: run away from the cursor.
  - **Asteroids**: you know the one. It never starts by itself, and the arrow keys only belong to it while it's open, so it can't hijack your scrolling. The window is a native `<dialog>`, which does the fiddly accessibility parts (trapping focus, Escape, making the page behind inert) better than I would by hand. Rotate your phone mid-game and the game carries on in the new shape.
  - **Cavern**: a side-scrolling cave flight with its own pages and a level editor, drawn with [PixiJS](https://pixijs.com) (also pinned, in `public/js/vendor/pixi/`). It's the one I tinker with: a fixed-step loop that allocates nothing per frame, a timing readout on the backquote key, and rules that run in Node with no browser. Every level is a JSON file that spells out everything, down to how fast the fuel drains, so the editor and a text editor are equally good ways to make one.

The JavaScript is written a bit like C++: classes with private fields, clear ownership, everything cleaned up in `dispose()`, and physics measured in pixels per second so it runs at the same speed on a 60 Hz laptop and a 144 Hz monitor. It's partly a style choice and partly an experiment in how far that style goes in modern JavaScript before it starts to look silly.

Every toy pauses when it's off screen or the tab is hidden, and shows a still frame if your system asks for reduced motion. There's also a small pause button, for anyone who'd rather read without things wriggling in the corner of their eye. If a toy can't start (no WebGL, say), it quietly bows out, panel and all, and everything else carries on. With JavaScript off, the toys don't show at all rather than sitting there as empty boxes.

## Tests

```bash
node --test 'tests/*.test.mjs'
```

Node's built-in test runner, no packages. It covers the Asteroids and Cavern rules (which never touch the DOM, so they test with plain numbers), the level format and editor, the scheduler that decides which toys run, and the site as files: broken links, images without sizes or alt text, missing sharing tags, and a release number or import map out of step.

## Releasing

```bash
node scripts/release.mjs
```

The host caches CSS, JavaScript and images for a week, so every CSS, JS and image URL in the pages ends in `?v=N`, and the number goes up by one for each release that changes any of them. Pages are sent with `Cache-Control: no-cache`, so a browser always checks for a new page and picks up the new URLs from it. A relative `import` drops the query string, so each page with scripts also has an import map that adds `?v=N` to each module it loads. Without it, returning visitors would get the new `main.js` talking to last week's modules, which is a fun bug to explain to nobody.

The script raises the number on every page, checks each import map lists exactly the modules its page loads, runs the tests and builds `../horderns-upload.zip`, ready to unpack into the web folder. It also refuses to go on if a CSS, JS or image URL is missing its number. `--no-bump` skips the first step, for a release that only changes words.

The favicon, home screen icon and sharing image are drawn from small HTML files in `scripts/images/` using the site's own fonts and colours; `render.sh` redraws them with headless Chrome.

## Type checking

Each file starts with `// @ts-check` and has JSDoc types, so an editor that understands TypeScript will flag mistakes without the code ever being compiled. The settings are in `tsconfig.json`; `types/pixi.d.ts` is PixiJS's own type file. To check it all from the command line:

```bash
npx -p typescript tsc -p .
```

