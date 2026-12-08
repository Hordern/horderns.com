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
- `public/index.html` is the homepage. Each write-up has its own folder: `leadlens/`, `help-desk-warm-up/`, `fitness-dashboard/` and `printiq/`.
- `public/images/` holds the screenshots, as WebP. The LeadLens ones use invented companies.
- `public/css/tokens.css` holds every colour, size and spacing value. Change the pink there and the dot, the links and the boids all change with it.
- `public/js/` holds the toys, one class per file:
  - **Lines**: soft ribbons on springs that chase your mouse, then wander off by themselves when you stop paying attention. Drawn with WebGL via [OGL](https://github.com/oframe/ogl).
  - **Boids**: a little flock following Craig Reynolds' three rules (don't crowd, line up, stick together), plus one of mine: run away from the cursor.
  - **Asteroids**: you know the one. It never starts by itself, and the arrow keys only belong to it while it's open, so it can't hijack your scrolling.

The JavaScript is written a bit like C++: classes with private fields, clear ownership, everything cleaned up in `dispose()`, and physics measured in pixels per second so it runs at the same speed on a 60 Hz laptop and a 144 Hz monitor. It's partly a style choice and partly an experiment in how far that style goes in modern JavaScript before it starts to look silly.

Every toy pauses when it's off screen or the tab is hidden, and shows a still frame if your system asks for reduced motion. If WebGL or the CDN isn't available, the lines quietly bow out and everything else carries on.

## Releasing

The host caches CSS and JavaScript for a week, so every CSS and JS URL ends in `?v=N`. When either changes, the number goes up by one on every page. A relative `import` drops the query string, so the homepage also has an import map that adds `?v=N` to each module. Without it, returning visitors would get the new `main.js` talking to last week's modules, which is a fun bug to explain to nobody.

## Type checking

Each file starts with `// @ts-check` and has JSDoc types, so an editor that understands TypeScript will flag mistakes without the code ever being compiled. To check it all from the command line:

```bash
npx -p typescript tsc --noEmit --allowJs --checkJs --strict --target es2022 --module es2022 --moduleResolution bundler --lib es2022,dom,dom.iterable public/js/main.js
```

