# Power Resolution Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give players a 0–1000 power control with tenfold finer aiming while preserving the existing maximum ballistic force.

**Architecture:** `shared/constants.js` owns the power maximum. Shared physics normalizes control values against that maximum. Server, UI, and bot code consume the same scale, so client prediction, authoritative calculation, and bot shots agree.

**Tech Stack:** Node.js, Socket.IO, Phaser, node:test.

## Global Constraints

- `1000` is physically identical to the previous `100`.
- Maximum projectile speed and all weapon behavior remain unchanged.
- No new gameplay setting is introduced.
- Normal keyboard increments are 1; Shift increments are 10.

---

### Task 1: Define and verify the shared power scale

**Files:**
- Modify: `shared/constants.js:115`
- Modify: `shared/physics.js:28-31`
- Modify: `test/physics-contract.test.js`

**Interfaces:**
- Consumes: `POWER.max` from `shared/constants.js`.
- Produces: `speedFromPower(power)` where `1000` maps to `PHYSICS.projectileMaxSpeed`.

- [ ] **Step 1: Write the failing tests**

```js
test('шкала мощности 1000 сохраняет прежнее максимальное усилие', () => {
  assert.equal(POWER.max, 1000);
  assert.equal(speedFromPower(500), PHYSICS.projectileMaxSpeed / 2);
  assert.equal(speedFromPower(1000), PHYSICS.projectileMaxSpeed);
});
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test test/physics-contract.test.js`

Expected: failure because `POWER.max` is 100 and power 500 is clamped to the old maximum.

- [ ] **Step 3: Implement the minimal shared change**

```js
const POWER = { min: 0, max: 1000 };
const p = Math.max(C.POWER.min, Math.min(C.POWER.max, Number(power) || 0));
return Math.max(PH.projectileMinSpeed, (p / C.POWER.max) * PH.projectileMaxSpeed);
```

- [ ] **Step 4: Run the focused test to verify it passes**

Run: `node --test test/physics-contract.test.js`

Expected: PASS.

### Task 2: Keep the authoritative room and bot on the same scale

**Files:**
- Modify: `room.js:26,374,398,1313,1868`
- Modify: `bot.js:7-100`
- Modify: `test/room-combat.test.js`

**Interfaces:**
- Consumes: `POWER` from `shared/constants.js`.
- Produces: player and bot `power` values in the inclusive 0–1000 range.

- [ ] **Step 1: Write the failing server regression**

```js
room.handleFire('shooter', { angle: 99, power: 550, weaponId: 'baby_missile' });
assert.equal(room.players.target.hp, 90);
```

- [ ] **Step 2: Run the focused test to verify it fails**

Run: `node --test test/room-combat.test.js`

Expected: direct-hit assertion fails because `handleFire` reduces 550 to 100.

- [ ] **Step 3: Implement the minimal server and bot conversion**

```js
const { POWER } = require('./shared/constants');
power = Math.max(POWER.min, Math.min(POWER.max, Number(power) || 0));
```

Use `POWER.max` for bot search bounds and scale the default player power to 700.

- [ ] **Step 4: Run focused room and bot tests**

Run: `node --test test/room-combat.test.js test/projectile-collision.test.js`

Expected: PASS.

### Task 3: Expose the scale in the player controls

**Files:**
- Modify: `public/index.html:152-157`
- Modify: `public/src/utils/InputHandler.js:7-11`
- Modify: `public/src/scenes/UIScene.js:1003,1097,1157`

**Interfaces:**
- Consumes: server `aim_update` values in 0–1000.
- Produces: local fire and aim events in 0–1000.

- [ ] **Step 1: Write a failing static UI contract test**

```js
assert.match(indexHtml, /id="power-value" min="0" max="1000" value="700"/);
assert.match(inputHandler, /const POWER_MAX = 1000/);
```

- [ ] **Step 2: Run it to verify it fails**

Run: `node --test test/power-scale-contract.test.js`

Expected: failure because the controls still stop at 100.

- [ ] **Step 3: Implement the UI values and wording**

Set both controls and defaults to 0–1000/700, remove `%`, retain keyboard steps 1 and 10, and use 700 as the UI fallback.

- [ ] **Step 4: Run the UI contract test**

Run: `node --test test/power-scale-contract.test.js`

Expected: PASS.

### Task 4: Full validation and release

**Files:**
- Modify: all files from Tasks 1–3 only.

- [ ] **Step 1: Run the complete suite in Node 24**

Run: `docker run --rm -v /home/mirivlad/git/burned_ground:/app -w /app node:24 npm test`

Expected: all tests pass.

- [ ] **Step 2: Build and run the production image locally**

Run: `docker build -t burned-ground:power-resolution .`

Expected: image builds successfully.

- [ ] **Step 3: Commit the implementation**

```bash
git add shared/constants.js shared/physics.js room.js bot.js public/index.html public/src/utils/InputHandler.js public/src/scenes/UIScene.js test
git commit -m "feat: increase aiming power resolution"
```

- [ ] **Step 4: Push and verify the GitHub Actions GHCR build**

Run: `git push origin main`

Expected: workflow completes successfully and the pulled `ghcr.io/mirivlad/burned_ground:latest` image reports the same version at `/api/health`.
