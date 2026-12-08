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
2. Toys: lines and Boids side by side, Asteroids below
3. Things I've built: LeadLens, Help Desk Warm-up, Fitness Dashboard
4. The day job: one short paragraph, linking to the PrintIQ page
5. Before that: two short paragraphs
6. One line of skills
7. Contact: email and LinkedIn

## The toys

- Lines and Boids each get their own panel and run at the same time. The click-to-switch toggle goes.
- On screens 768px and wider: two equal panels, about 220-240px high. The toys should show without scrolling on a normal laptop.
- Lines drift gently by themselves, then follow the mouse or finger when someone interacts, and drift again after a few idle seconds. The panel should never look empty.
- Below 768px: one panel with a small text chooser above it: lines, boids, asteroids. Start on Boids. Only the chosen toy runs. The chooser must work by touch and keyboard and show which one is selected. Touching lines or Boids must not stop the page scrolling.
- Asteroids on phones needs simple touch controls (turn left, turn right, thrust, fire) that only appear while playing. If that can't be made to feel good, leave Asteroids out of the phone chooser and say so.
- Asteroids never starts by itself. On larger screens it keeps its click-to-play bar. Arrow keys only control it while it is open.
- Pause each animation when it is off screen or the browser tab is hidden. With reduced motion turned on, show a still frame.
- If WebGL or the CDN script fails, Boids, Asteroids and the rest of the page still work.

## Technical

- Plain HTML, CSS and JavaScript. No framework, no build step, no package manager.
- Run locally with `python3 -m http.server 8765 --directory public`.
- Check desktop and phone widths, links, page titles, meta descriptions and the browser console.
- Commit after each major step.

### Releasing

The host tells browsers to cache CSS and JavaScript for 7 days, so returning visitors keep old files unless the URL changes. Every CSS and JS URL carries a release number, `?v=N`.

- When any CSS or JS file changes, raise `N` by one everywhere, on every page, in the same commit. One number for the whole site keeps it simple.
- That covers the stylesheet `<link>`s on every page, the `main.js` `<script>`, and every entry in the homepage's import map.
- Why the import map: a relative `import` drops the query string, so `main.js?v=N` alone would leave the modules it imports on their old cached copies. The map points each module's plain URL at its `?v=N` URL. Import lines in the code stay plain, so type checking still works.
- A new JS module needs a new entry in the map. A module missing from the map still works, but returning visitors may get a stale copy.
- To check: the first command should list a single version, and the other two should print the same count:

```bash
grep -rhoE '\?v=[0-9]+' public | sort | uniq -c
find public/js -name '*.js' ! -name main.js | wc -l
grep -c '": "/js/.*\.js?v=' public/index.html
```

### CSS

Every colour and shared value is defined once, in one file. Changing it there changes it everywhere, including in the toys.

- No `<style>` blocks and no `style=""` attributes. CSS lives in `public/css/`:
  - `tokens.css`: custom properties on `:root` only. The single source of truth
  - `base.css`: reset, page frame, type, links, footer, anything used on every page
  - `home.css`: homepage sections and toys
  - `article.css`: LeadLens, PrintIQ and later write-ups
- Pages load `tokens.css` first with a normal `<link>`. No `@import`, no preprocessor.
- Two layers in `tokens.css`:
  - base colours, such as `--pink: #ec4067`. The only place a hex or rgb value appears
  - roles that point to them, such as `--color-accent: var(--pink)`, `--color-text`, `--color-text-soft`, `--color-page`, `--color-border`
- Other CSS files use the role names, never raw colours or base names.
- See-through versions come from the same colour, for example `color-mix(in srgb, var(--color-accent) 40%, transparent)`.
- Also define fonts, the text size scale, spacing steps, corner radii, border widths, transition times and layer order there. One-off layout values can stay where they are used.
- Merge near-duplicates. Faint borders and fills use a few named steps.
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
  - `toys/BoidsToy.js`, with a `Boid` class
  - `toys/LinesToy.js`
  - `toys/asteroids/`: `AsteroidsGame.js` (rules and state), `Ship.js`, `Asteroid.js`, `Bullet.js`, `GameRenderer.js`, `InputController.js`, `GamePanel.js`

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

- A toy that fails must not break the others or the page. The OGL library stays a pinned version, loaded only by `LinesToy.js`.
- The page text must be readable with JavaScript turned off.

## Folder layout

- `public/` is the website and the only folder that gets deployed.
