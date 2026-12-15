# horderns.com

Personal site of Daniel Hordern: a few interactive toys and write-ups of things he has built. Static HTML, CSS and JavaScript.

## This repo is public

Assume everyone will read every file, comment, commit message and branch name.

- Personality is welcome. Comments, commit messages and the README can be dry, curious or a bit funny, and can say why something was fun or annoying to build.
- Leave out private planning notes, and anything about other people or employers beyond what the site itself says.
- No passwords, keys, private URLs, local paths or customer data.
- Commit messages describe the change to the code or page, not the reasons behind personal choices.
- Private working notes go in `CLAUDE.local.md` and `NEXT.md`, which Git ignores.

## Look and feel

- A personal site: plain, relaxed and easy to scan.
- Big light serif type, a quiet background, plenty of space, and colour mainly where something moves.
- New pages should look like they were always part of the site.
- No hero banners, icon grids, stat counters, skill bars, stock photos or gradients.
- Copy is first person, plain and in Australian spelling. Never invent facts.

## Homepage order

1. Site name, small name and job line, short intro
2. Toys: lines and Boids side by side, Asteroids below, with small links to Cavern and its level editor beside the Asteroids bar
3. Things I've built: LeadLens, Help Desk Warm-up, Fitness Dashboard, Climate controller
4. The day job: short paragraphs, linking to the PrintIQ and Keeping IT running pages
5. Before that: a few short paragraphs, undated
6. What I work with: one plain line, small labelled groups of tags in one panel (only the PrintIQ tag and the Microsoft 365 group name link, to their pages), with SC-900 as the last row
7. Contact: email and LinkedIn

## The toys

- Lines and Boids each get their own panel and run at the same time. The click-to-switch toggle goes.
- On screens 768px and wider: two equal panels, about 220-240px high. The toys should show without scrolling on a normal laptop.
- Lines drift gently by themselves, then follow the mouse or finger when someone interacts, and drift again after a few idle seconds. The panel should never look empty.
- Below 768px: one panel with a small text chooser above it: lines, boids, asteroids. Start on Boids. Only the chosen toy runs. The chooser must work by touch and keyboard and show which one is selected. Touching lines or Boids must not stop the page scrolling.
- Asteroids on phones needs simple touch controls (turn left, turn right, thrust, fire) that only appear while playing. If that can't be made to feel good, leave Asteroids out of the phone chooser and say so.
- Asteroids never starts by itself. On larger screens it keeps its click-to-play bar. Arrow keys only control it while it is open.
- The open game is a native modal `<dialog>`: it has a name, focus moves in and stays in, the page behind is inert, Escape closes it and focus goes back to the play button. Play and close are separate real buttons. Space and Enter belong to a focused button, not the game.
- Resizing the window or rotating a phone mid-game keeps the score and the game in progress, with every object inside the new area. Held controls are let go when the window blurs or the tab is hidden.
- Pause each animation when it is off screen or the browser tab is hidden. With reduced motion turned on, show a still frame.
- One small pause/play button for Lines and Boids, beside the Asteroids bar on larger screens and beside the chooser on phones. It goes through `ToyScheduler` and is hidden with reduced motion on.
## Cavern

A side-scrolling cave game at `/cavern/`, with a level editor at `/cavern/editor/`. It's an original game in the style of the early scrolling shooters. It must not copy any existing game's name, art, levels or look.

- Built on PixiJS, vendored like OGL (see Robustness). WebGL first, with Canvas 2D as the fallback.
- The game loop is meant to be tuned by hand: a fixed step (`LOOP_CONFIG` in `GameLoop.js`), no allocation per frame (pools for shots, bombs and blasts), and a timing readout on the backquote key or `?stats`.
- The rules (`CavernGame.js` and what it uses) never touch the DOM or Pixi, so they run in Node and could run in a desktop wrapper unchanged.
- Levels are JSON files in `public/cavern/levels/`, listed in `index.json`. A level states everything: view size, terrain, checkpoints, every rule and every score. `parseLevel` fills nothing in, and rejects a file with anything missing or out of range. The format has a version number; a change to its shape raises `LEVEL_VERSION` in `Level.js`, and old files are converted, not guessed at.
- `serializeLevel` decides how a level file looks. The built-in levels must match it byte for byte (a test checks), so a level saved from the editor and a built-in one diff cleanly.
- Keys and touch: the game's keys only work while its board has focus. Touch controls show on touch screens only, beside the board when a phone is sideways. Controls are let go on blur and when the tab is hidden, and the game pauses.
- The editor saves a draft in `localStorage` and hands a level to the game for a play test the same way. Nothing is sent anywhere.

- A toy that can't start (or loses WebGL for good) has its panel and chooser button hidden, and phones move to a toy that works. If every toy fails, the toy area is hidden. Without JavaScript, `css/no-js.css` (loaded in `<noscript>`) hides the toys, so there are no empty panels or dead buttons.

## Technical

- Plain HTML, CSS and JavaScript. No framework, no build step, no package manager.
- Run locally with `python3 -m http.server 8765 --directory public`.
- Check desktop and phone widths, links, page titles, meta descriptions and the browser console.
- Commit after each major step.
- Don't add an `.htaccess` file to `public/`; a test fails if one appears. The live one is edited by hand, and `server/htaccess-rules.conf` keeps a copy of the lines added to it.
- Every JavaScript file under `public/` ends in `.js`, never `.mjs`. The host serves `.mjs` as `application/octet-stream`, and browsers refuse to run a module with that type. A test enforces it. Files in `scripts/` and `tests/` can be `.mjs`.

### Tests

`tests/` uses Node's built-in test runner, with no packages. Run with `node --test 'tests/*.test.mjs'`.

- `asteroids.test.mjs`: the game rules (movement, wrapping, collisions, scoring, waves, restart, resizing)
- `scheduler.test.mjs`: `ToyScheduler`'s start and stop rules, with small fakes for the browser parts
- `cavern.test.mjs`: Cavern's level format (strict parsing, round trips, the built-in levels), terrain, the game rules (scrolling, fuel, crashes, checkpoints, shooting, bombing, rockets, finishing, same inputs give the same game) and the editor's model with undo
- `site.test.mjs`: the site as files: local links and images exist, images have sizes and alt text, every page has its title, description and sharing tags, one release number on every CSS, JS and image URL, an import map on each page listing every module that page loads, every page in the sitemap and linked from the homepage, and no `.htaccess`

Strict type checking must pass with no errors: `npx -p typescript tsc -p .` (settings in `tsconfig.json`; `types/pixi.d.ts` is PixiJS's own type file, kept outside `public/`).

### Releasing

The host tells browsers to cache CSS, JavaScript and images for 7 days, so returning visitors keep old files unless the URL changes. Every local CSS, JS and image URL in the pages carries a release number, `?v=N`. Pages themselves are sent with `Cache-Control: no-cache`, so browsers always check for a new page, and the page then points at the new URLs. Page URLs never get a number. That rule lives in the live `.htaccess`, added by hand below cPanel's own lines; `server/htaccess-rules.conf` is the reference copy. Change both together.

- Before an upload that changes any CSS, JS or image, run `node scripts/release.mjs`. It raises `N` by one on every page, checks every CSS, JS and image URL carries it, checks the import map, runs the tests and builds `../horderns-upload.zip` (index.html at the top level, files 644, folders 755, no `.DS_Store`). Commit the raised number with the release. For an upload with no CSS, JS or image changes, `node scripts/release.mjs --no-bump` does the rest without raising it. One number for the whole site keeps it simple.
- `N` covers the stylesheet `<link>`s on every page (including the `<noscript>` one), the `main.js` `<script>`, every entry in the homepage's import map, every `<img>` (and any `srcset`), the favicon and home screen icon `<link>`s, and the sharing image in `og:image` and `twitter:image`.
- A new image, stylesheet or script needs `?v=N` on its URL when it's added. The release script and `site.test.mjs` both refuse to pass without it. Replacing an image under the same name counts as an image change, so raise `N`.
- Why the import map: a relative `import` drops the query string, so `main.js?v=N` alone would leave the modules it imports on their old cached copies. The map points each module's plain URL at its `?v=N` URL. Import lines in the code stay plain, so type checking still works.
- Each page that loads modules has its own map, listing exactly the modules that page reaches from its `<script type="module">`, including bare names such as `pixi.js`. `scripts/importMaps.mjs` follows the imports; the release script and `site.test.mjs` both use it and refuse to pass if a map is missing a module or lists one the page never loads.

### CSS

Every colour and shared value is defined once, in one file. Changing it there changes it everywhere, including in the toys.

- No `<style>` blocks and no `style=""` attributes. CSS lives in `public/css/`:
  - `tokens.css`: custom properties on `:root` only. The single source of truth
  - `base.css`: reset, page frame, type, links, footer, anything used on every page
  - `home.css`: homepage sections and toys
  - `article.css`: LeadLens, PrintIQ, Keeping IT running and later write-ups
  - `no-js.css`: loaded only inside `<noscript>` on the homepage; hides the toys
- Pages load `tokens.css` first with a normal `<link>`. No `@import`, no preprocessor.
- Two layers in `tokens.css`:
  - base colours, such as `--pink: #ec4067`. The only place a hex or rgb value appears
  - roles that point to them, such as `--color-accent: var(--pink)`, `--color-text`, `--color-text-soft`, `--color-page`, `--color-border`
- Other CSS files use the role names, never raw colours or base names.
- See-through versions come from the same colour, for example `color-mix(in srgb, var(--color-accent) 40%, transparent)`.
- Also define fonts, the text size scale, spacing steps, corner radii, border widths, transition times and layer order there. One-off layout values can stay where they are used.
- Merge near-duplicates. Faint borders and fills use a few named steps.
- Informative text (labels, captions, footer, hints, the game's status line) reaches at least 4.5:1 on every background it sits on. Decoration can stay faint.
- JavaScript has no colour values. `core/palette.js` reads the toy colours (`--toy-1` to `--toy-5`, and the game's colours) from the CSS once at startup and passes them to the toys.
- Media queries can't read custom properties. Use one phone breakpoint, 768px, noted in `tokens.css`. JavaScript keeps its copy in a single named constant.
- Comment each group of tokens with what it is for, and explain any rule that isn't obvious.

### JavaScript

Write it the way an experienced C++ programmer would: clear classes, strict ownership, explicit types and predictable lifetimes. It must still be idiomatic modern JavaScript, not C++ syntax forced into it.

**Files**

- No inline scripts and no inline event handlers such as `onclick`. All JavaScript lives under `public/js/`. The one exception is the homepage's `<script type="importmap">`, which is data, not code (see Releasing).
- Native ES modules, loaded with one `<script type="module" src="/js/main.js?v=N">`. No bundler, framework or npm packages.
- One main class per file, file named after the class. Suggested layout:
  - `main.js`: the equivalent of `main()`. Finds the elements, builds the objects, starts them. No toy logic.
  - `core/Toy.js`: abstract base class
  - `core/ToyScheduler.js`: decides which toys run (on screen, tab visible, reduced motion, phone choice)
  - `core/Vec2.js`, `core/random.js`, `core/palette.js`: shared helpers, only if used by more than one file
  - `ui/ToyChooser.js`: the phone chooser
  - `ui/PauseButton.js`: pause/play for Lines and Boids
  - `toys/BoidsToy.js`, with a `Boid` class
  - `toys/LinesToy.js`
  - `toys/asteroids/`: `AsteroidsGame.js` (rules and state), `Ship.js`, `Asteroid.js`, `Bullet.js`, `GameRenderer.js`, `InputController.js`, `GamePanel.js`
  - `cavern/`: the Cavern game and editor (see Cavern), with `play.js` and `edit.js` as each page's `main()`
  - `vendor/ogl/` and `vendor/pixi/`: the two third-party files, see Robustness

**Classes**

- `Toy` defines the interface: `start()`, `stop()`, `resize()`, `drawStill()`, `dispose()`. Methods a subclass must provide throw if they aren't overridden. The scheduler only knows about `Toy`.
- Private `#fields` and `#methods` by default. Public only what callers need.
- Constructors leave the object valid and ready to use. Dependencies (canvas, config, callbacks) are passed in, never looked up globally.
- Prefer composition. The only inheritance is from `Toy`, one level deep.
- Enums as frozen objects, for example `GameState.PLAYING`. No string comparisons scattered through the code.

**Ownership and lifetime**

- Whoever creates something cleans it up. `dispose()` cancels animation frames, disconnects observers and removes listeners (use an `AbortController` signal). It is safe to call twice.
- No globals, no singletons, no mutable state at module level. Importing a module has no side effects.

**Types and constants**

- JSDoc types on every class, public method and config object, with `// @ts-check` at the top of each file. Fix what the checker reports rather than silencing it.
- Settings in frozen config objects with units in the name, such as `maxSpeedPxPerSec`. No unexplained numbers.
- `const` by default, `let` only when it changes, never `var`. Strict equality.

**Update and render**

- Keep `#update(dtSec)` and `#render()` separate. Movement depends on elapsed time, not frame rate, with large time steps capped.
- Don't create new objects or arrays every frame in the Boids, lines or game loops where they can be reused.
- Game rules don't touch the DOM or canvas, so they can be tested alone.

**Style**

- PascalCase classes and their files, camelCase methods and variables, UPPER_SNAKE_CASE constants.
- Short methods that do one thing. Guard clauses over deep nesting.
- Comments can be generous. Start each file with what it does and how it fits in. Explain the algorithms (flocking rules, springs, collision, wrapping), the reasons behind choices, units and edge cases. Write for a reader who has never seen the code. Don't restate what a line plainly does.
- No Hungarian notation, getters and setters for everything, factories, or layers nobody needs. If a class would be trivial, use a function.

**Robustness**

- A toy that fails must not break the others or the page.
- OGL is hosted with the site, not loaded from a CDN: `public/js/vendor/ogl/` holds `ogl.js` (version 0.0.32, the package's `dist/ogl.mjs` with only the name changed), its MIT `LICENSE`, and `SOURCE.txt` with where it came from and its checksum. It is one bundled file with no imports of its own. Only `LinesToy.js` loads it. To upgrade, replace the files, update `SOURCE.txt` and check the lines still draw.
- PixiJS is hosted the same way: `public/js/vendor/pixi/` holds `pixi.js` (version 8.23.0, the package's `dist/pixi.min.mjs` with only the name changed), its MIT `LICENSE` and `SOURCE.txt`. Only the Cavern pages load it, by the bare name `pixi.js` through their import maps. Its matching type file is `types/pixi.d.ts`. To upgrade, replace all of them, update `SOURCE.txt`, and play a level and open the editor.
- The page text must be readable with JavaScript turned off.

## Folder layout

- `public/` is the website and the only folder that gets deployed.
- `types/`: type files for type checking only, never uploaded. `tsconfig.json` sits at the top.
- `tests/`: the test suite. `server/`: reference copies of server settings that are applied by hand, never uploaded. `scripts/`: the release script, and `scripts/images/`, the sources for the favicon, home screen icon and sharing image (`render.sh` redraws them with headless Chrome).
