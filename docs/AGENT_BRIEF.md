# Brief for every implementation agent (read fully before starting)

You are part of a parallel team building **ASH CIRCUIT**, an original Three.js 3D twin-stick science-fantasy action RPG
(references for *feel and readability only*: Hades, Dreadhunter — never copy their assets, names, characters or UI).
Repo: `/home/user/3DTripleA`. Read `docs/ARCHITECTURE.md`, `docs/VISION.md`, `docs/ART_SPEC.md` first.

## Rules
1. **Only edit files in paths you own** (table in ARCHITECTURE.md). Need something elsewhere? Write a small adapter in your
   own area, or describe the requested change in your final report. Exception: you may *add* new test files `tests/<area>.*.test.js`.
2. **Do not git commit, push, or change branches.** The lead integrates and commits.
3. **Do not run `npm install`** of new packages without strong need (report it instead). three is installed; use `three/addons/...`.
4. A shared Vite dev server runs at `http://localhost:5173` (HMR off). **Do not start another on 5173.** If it is down, start
   one on your own port: `npx vite --port 51XX --strictPort` (A=5181, B=5182, C=5183, D=5184, E=5185, F=5186, G=5187, H=5188).
5. Runtime capture: `node tools/capture.mjs --url "http://localhost:5173/?scene=lab" --out captures/tmp/<you>_x.png --w 960 --h 540 [--script path.mjs] [--wait 3000]`.
   It prints console errors + stats. Rendering is CPU SwiftShader — slow (≈5–15 fps). Keep captures few and small; use
   `?manual=1` + `__game.step(n)` for deterministic stepping. Use the Read tool on PNGs to actually look at them.
   For isolated work you may make a viewer page, e.g. `?scene=lab&view=hunter`, or your own `tools/viewers/<you>.html`.
6. **Determinism:** simulation randomness via `RNG` (`src/core/rng.js`). Fixed step 1/60.
7. No external assets/URLs/CDNs. Everything procedural (geometry, canvas textures, shaders, WebAudio synthesis).
8. Quality bar is premium: strong silhouettes at gameplay distance, consistent materials, no z-fighting, no floating props,
   no console errors, no per-frame allocations in hot loops, dispose GPU resources on scene exit.
9. Shared dirs may not yet contain others' work — code defensively against `ctx.fx`, `ctx.audio`, etc. being absent, and
   communicate only via the documented events/contracts.
10. Never claim something works without having run it. Report honestly.

## Final report (your last message) — required sections
**Changes made** (files) · **How to run/inspect** (URLs, debug keys) · **Tests performed** (commands + results, capture paths) ·
**Known defects** · **Integration risks & dependencies / requests to other owners**.
