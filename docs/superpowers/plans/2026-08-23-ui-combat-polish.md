# UI and Combat Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `test-driven-development` task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Improve readability and weapon identification, synchronize turn/round progression with combat effects, restrict shopping to pre-turn windows, and release a locally verified Docker build.

**Architecture:** The server remains authoritative for shop availability and resolution timing. `shared/weapons.js` owns concise presentation identifiers; Phaser and WebAudio map those identifiers to procedural visuals and sound. The UI renders server-supplied shop deadlines and never grants authority locally.

**Tech Stack:** Node.js, Socket.IO, Phaser 3, WebAudio, HTML/CSS, Node test runner, Docker.

## Global Constraints

- Keep the logical game map at `1280x720`; correct canvas ownership and rendering before considering a larger map.
- The first-round shop is open for exactly 30 seconds and shows a server-authoritative countdown.
- The shop is inaccessible after the first `turn_start` of a round; inventory remains openable throughout a match for participants.
- Terrain destruction grants no money; damage, kill, and round-win rewards remain.
- A turn or round cannot progress until the final weapon effect and terrain stabilization are complete.
- Destructive visual effects last approximately two seconds and are cleaned up on reset.
- Commit each independently verified logical stage.

---

### Task 1: Server-owned shop windows and economy

**Files:**
- Modify: `shared/constants.js`
- Modify: `room.js`
- Modify: `bot.js`
- Modify: `test/game-flow.test.js`

**Interfaces:**
- Produces `Room.shopOpen`, `Room.shopClosesAt`, `Room.openShopWindow(durationMs)`, and `shop_state { open, closesAt, round }`.
- `buyWeapon` and `buyItem` accept purchases only while `shopOpen === true`.

- [ ] Write a failing Socket.IO test proving first-round shopping remains open for 30 seconds, then closes before `turn_start`.
- [ ] Write a failing test proving a terrain explosion changes terrain without emitting a positive terrain money reward.
- [ ] Implement `GAME.initialShopTime = 30000`, shop state broadcast/snapshot state, guarded purchase methods, and bot purchases in the open window.
- [ ] Remove `ECONOMY.perTerrainPixel` and the terrain reward call.
- [ ] Run `npm test -- test/game-flow.test.js`; commit `feat: add timed pre-round shop phase`.

### Task 2: Weapon presentation and resolution barrier

**Files:**
- Modify: `shared/weapons.js`
- Modify: `room.js`
- Modify: `public/src/scenes/GameScene.js`
- Modify: `public/src/utils/Sound.js`
- Test: `test/game-flow.test.js`

**Interfaces:**
- Each weapon has `presentation: { icon, projectile, explosion, sound, effectMs }`.
- The server waits for `effectMs` after the final impact before `endTurn` or `endRound`.

- [ ] Write failing tests for complete presentation metadata and for delayed `turn_start` after a terminal explosion.
- [ ] Add family profiles for missile, nuclear, roller, cluster, napalm, digger, earth, and tracer weapons.
- [ ] Replace universal projectile dots and generic blasts with profile-selected Phaser graphics; retain a persistent trail only for the tracer.
- [ ] Add profile-selected WebAudio sounds, including a non-silent earth impact.
- [ ] Run focused tests and `node --check` for changed client/server modules; commit `feat: distinguish weapons and wait for effects`.

### Task 3: Readable UI, icons, shop countdown, and canvas correction

**Files:**
- Modify: `public/index.html`
- Modify: `public/styles.css`
- Modify: `public/src/main.js`
- Modify: `public/src/scenes/UIScene.js`
- Modify: `public/src/utils/InputHandler.js`
- Modify: `public/src/utils/Sound.js`

**Interfaces:**
- `UIScene` renders `shop_state`, displays a server-clock countdown, and automatically closes the modal when unavailable.
- `InputHandler` exposes user-originated angle changes separately from restored/synchronized values.

- [ ] Add a failing DOM-level or browser smoke assertion that only one game canvas exists and fits its wrapper.
- [ ] Remove the unused HTML canvas and scope rendering CSS to Phaser's canvas.
- [ ] Raise menu and modal typography to readable contrast, style password/number/select controls, and add the footer version from package metadata.
- [ ] Render static SVG weapon pictograms beside all shop, inventory, and active-weapon labels.
- [ ] Add throttled turret movement audio only for player input.
- [ ] Run syntax/tests and visual browser checks at 1280x720 and 1920x1080; commit `feat: improve game UI readability and controls`.

### Task 4: Round result pacing and integrated verification

**Files:**
- Modify: `shared/constants.js`
- Modify: `room.js`
- Modify: `public/src/scenes/UIScene.js`
- Modify: `test/game-flow.test.js`
- Modify: `README.md`

**Interfaces:**
- `GAME.roundResultDelayMs = 2000` delays the round-result overlay after effect/stabilization completion.

- [ ] Write a failing event-order test showing `round_end` is delayed by the configured hold.
- [ ] Implement the round-closing timer without re-enabling controls or allowing purchases.
- [ ] Document the pre-round shop restriction and version display.
- [ ] Run all tests, syntax checks, two-client Socket.IO smoke, and browser captures; commit `feat: pace round results after combat effects`.

### Task 5: Release verification

**Files:**
- Modify only if release verification exposes a defect.

- [ ] Run fresh `git status`, all Node tests, and syntax checks.
- [ ] Build the Docker image locally, run it with a temporary named container, and exercise its HTTP and Socket.IO game startup path.
- [ ] Push `main`, wait for the Docker workflow, pull `ghcr.io/mirivlad/burned_ground:latest`, and repeat the startup smoke test with the pulled image.
- [ ] Report immutable commit, CI run, image digest, and any remaining limitation.
