# Authoritative Combat and Observable Turns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make visible projectile contact authoritative, give every player shop access during their own first turn of every round, synchronize player preparation and active-turn UI actions, and optionally change wind at turn boundaries.

**Architecture:** Shared physics computes a swept projectile path, while the server supplies the authoritative trajectory and combat outcome. Room state owns per-player first-turn shop eligibility, saved controls, shared modal state, and wind policy. Clients keep local preparation controls editable while rendering active-player state and mirrored modals read-only.

**Tech Stack:** Node.js 24, Node test runner, Socket.IO, Phaser 3, browser JavaScript, HTML/CSS, Docker, GitHub Actions/GHCR.

## Global Constraints

- Keep the logical map at `1280x720` and the tank damage rectangle at `32x16`.
- Keep the 30-second common shop before the match; remove common inter-round shops.
- In every round, each player may shop only during that player's first playable turn.
- Inventory remains locally available outside the player's turn.
- Self-damage and self-kill remain possible, but never award damage money, kill money, or a kill count.
- Local aim, power, and weapon selection persist outside the player's turn.
- Do not transmit a cursor or allow observers to operate mirrored controls.
- Unchecked per-turn wind preserves one random wind value for the full round.
- Commit every independently verified stage.

---

### Task 1: Swept tank and terrain collision

**Files:**
- Modify: `shared/physics.js`
- Modify: `room.js`
- Modify: `public/src/scenes/GameScene.js`
- Create: `test/projectile-collision.test.js`
- Create: `test/room-combat.test.js`

**Interfaces:**
- `calculateProjectileTrajectory({ startX, startY, angle, power, wind, heights, tanks, shooterId }) -> Array<{x:number,y:number}>`
- `segmentTankIntersection(from, to, tank) -> null | { t:number, x:number, y:number, tankId:string }`
- Ordinary `shot` adds `trajectory: Array<{x:number,y:number}>`.
- `simulateMirv` accepts the same optional `tanks` and `shooterId` collision inputs.

- [ ] **Step 1: Write failing swept-collision tests**

```js
test('fast projectile segment stops on a tank instead of skipping through it', () => {
  const trajectory = calculateProjectileTrajectory({
    startX: 100, startY: 584, angle: 99, power: 55, wind: 0,
    heights: flatTerrain(600),
    tanks: [{ playerId: 'target', x: 500, y: 600 }],
    shooterId: 'shooter'
  });
  const impact = trajectory.at(-1);
  assert.equal(distanceToTankHitbox({
    impactX: impact.x, impactY: impact.y, tankX: 500, tankGroundY: 600
  }), 0);
  assert.ok(impact.y <= 600);
});

test('terrain collision ends on the visible surface', () => {
  const trajectory = calculateProjectileTrajectory({
    startX: 100, startY: 584, angle: 99, power: 55, wind: 0,
    heights: flatTerrain(600)
  });
  assert.ok(Math.abs(trajectory.at(-1).y - 600) <= 1);
});
```

- [ ] **Step 2: Run RED**

Run: `node --test test/projectile-collision.test.js`

Expected: FAIL because the current trajectory ignores `tanks` and ends below `y=600`.

- [ ] **Step 3: Implement first-contact helpers**

Add a slab-based segment/AABB intersection for tanks and a one-pixel DDA scan for heightmap contact. For every physics tick, choose the smallest contact parameter `t`, append that contact point, and end the trajectory. Ignore the shooter only until the path has exited its initial rectangle; include it on a returning path.

```js
function segmentTankIntersection(from, to, tank) {
  const box = {
    left: tank.x - PH.tankWidth / 2,
    right: tank.x + PH.tankWidth / 2,
    top: tank.y - PH.tankHeight,
    bottom: tank.y
  };
  // Liang-Barsky/slab intersection returns the first t in [0, 1].
}

function terrainIntersection(from, to, heights) {
  const steps = Math.max(1, Math.ceil(Math.max(
    Math.abs(to.x - from.x), Math.abs(to.y - from.y)
  )));
  // Return the first sampled x whose line y reaches heights[floor(x)],
  // with y snapped to that visible height.
}
```

- [ ] **Step 4: Pass live tank targets from the server and emit the path**

In `Room.handleFire`, pass `this.tanks` and `playerId`, and include the resulting ordinary trajectory in `shot`. Pass the same targets to MIRV simulation. In `GameScene.handleShot`, prefer `data.trajectory` and retain local recomputation only as fallback.

- [ ] **Step 5: Write the failing full-damage Room test**

Construct a real `Room`, replace only timers with immediate callbacks, set flat terrain and tanks at `(100,600)` and `(500,600)`, fire Baby Missile at angle `99`, power `55`, and assert the emitted target damage is `10`, not `5`.

- [ ] **Step 6: Run GREEN and regression tests**

Run:

```bash
node --test test/projectile-collision.test.js test/room-combat.test.js test/physics-contract.test.js test/tank-physics.test.js
node --check shared/physics.js
node --check room.js
node --check public/src/scenes/GameScene.js
```

Expected: all tests PASS and syntax checks produce no output.

- [ ] **Step 7: Commit**

```bash
git add shared/physics.js room.js public/src/scenes/GameScene.js test/projectile-collision.test.js test/room-combat.test.js
git commit -m "fix: make projectile impacts authoritative"
```

### Task 2: Per-player first-turn shop and self-damage rewards

**Files:**
- Modify: `room.js`
- Modify: `public/src/scenes/UIScene.js`
- Modify: `public/index.html`
- Modify: `test/game-flow.test.js`
- Modify: `test/room-combat.test.js`

**Interfaces:**
- `Room.firstTurnShopUsed: Set<string>` resets in `startNewRound`.
- `Room.shopPlayerId: null | string` identifies common or player-scoped access.
- `Room.canShop(playerId) -> boolean` is the single purchase authority.
- `shop_state` becomes `{ open, closesAt, round, playerId }`.

- [ ] **Step 1: Add failing shop integration tests**

Replace the old assertion that the shop closes before first turn. Test these event sequences:

```js
assert.equal(opened.playerId, null); // common 30-second window
assert.equal(firstTurnShop.playerId, firstTurn.playerId);
// purchase by current first-turn player succeeds
// purchase by another player returns /текущему игроку/i
// after fire, the same player's later turn returns /первый ход/i
// next round resets eligibility for both players
// no shop_state with playerId === null is emitted between rounds
```

- [ ] **Step 2: Run RED**

Run: `node --test --test-name-pattern="магазин" test/game-flow.test.js`

Expected: FAIL because `shop_state` has no `playerId`, `startTurn` closes the shop, and `endRound` opens a common inter-round shop.

- [ ] **Step 3: Implement server eligibility**

Initialize `shopPlayerId = null` and `firstTurnShopUsed = new Set()`. Add:

```js
canShop(playerId) {
  return this.shopOpen && (!this.shopPlayerId || this.shopPlayerId === playerId);
}

openPlayerTurnShop(playerId) {
  this.shopOpen = true;
  this.shopPlayerId = playerId;
  this.shopClosesAt = this.turnStartTime + this.config.turnMs;
  this.emit('shop_state', this.shopState());
}
```

Reset the set in `startNewRound`. In `startTurn`, mark the current playable player on first use and open their scoped shop. Close it in `handleFire`, `endTurn`, timeout, disconnect, death, and round cleanup. Remove the `openShopWindow(GAME.interRoundTime)` call from `endRound`. Use `canShop` in both purchase methods.

- [ ] **Step 4: Keep bot purchasing scoped**

Replace all-bot stocking during every window with `stockBotForTurn(playerId)`, called once when a bot receives its first turn in a round. The common pre-match window remains available to humans and retains its 30-second countdown.

- [ ] **Step 5: Update client eligibility and copy**

Store `shop.playerId`. Define local eligibility as:

```js
const eligible = this.shop.open &&
  (!this.shop.playerId || this.shop.playerId === window.network.playerId);
```

Show the button/countdown only when eligible. Replace the hint with `Магазин доступен перед матчем и во время вашего первого хода каждого раунда`.

- [ ] **Step 6: Add explicit self-damage reward tests**

In `test/room-combat.test.js`, call `damagePlayer('self', 20, 'self', 'explosion')` and lethal self-damage. Assert HP/death changes, while money, total earned, and kills do not. Add a shield case proving absorption still works.

- [ ] **Step 7: Run GREEN and commit**

Run:

```bash
node --test test/game-flow.test.js test/room-combat.test.js
node --check room.js
node --check public/src/scenes/UIScene.js
```

Then:

```bash
git add room.js public/src/scenes/UIScene.js public/index.html test/game-flow.test.js test/room-combat.test.js
git commit -m "feat: open shop on each player first turn"
```

### Task 3: Persistent controls and observable active-player actions

**Files:**
- Modify: `server.js`
- Modify: `room.js`
- Modify: `public/src/utils/Network.js`
- Modify: `public/src/utils/InputHandler.js`
- Modify: `public/src/scenes/GameScene.js`
- Modify: `public/src/scenes/UIScene.js`
- Modify: `public/index.html`
- Modify: `public/styles.css`
- Modify: `test/game-flow.test.js`

**Interfaces:**
- Client emits `aim_update { angle, power }` and `interface_action { panel, open }`.
- Server emits `aim_update { playerId, angle, power }`, `weapon_selected { playerId, weaponId }`, and `interface_action { playerId, panel, open }`.
- `UIScene.remoteInventories[playerId]` stores observed inventory payloads.
- `UIScene.sharedModal` stores `{ playerId, panel } | null`.

- [ ] **Step 1: Write failing two-client state tests**

Use two human sockets. While it is not Alice's turn, emit `aim_update {angle:123,power:44}` and `select_weapon`. Assert Bob receives authoritative updates and a reconnect snapshot contains Alice's saved values. Emit `interface_action` from a non-current player and assert no broadcast; emit from current player and assert broadcast.

- [ ] **Step 2: Run RED**

Run: `node --test --test-name-pattern="прицел|интерфейс|оружие" test/game-flow.test.js`

Expected: FAIL because `aim_update`, `weapon_selected`, and `interface_action` are not implemented.

- [ ] **Step 3: Implement server state and validation**

Add socket handlers that derive identity from `socket.playerId`. Implement:

```js
updateAim(playerId, { angle, power }) {
  const p = this.players[playerId];
  if (!p || !p.isAlive || this.phase !== 'playing') return;
  p.angle = Math.max(0, Math.min(180, Math.round(Number(angle))));
  p.power = Math.max(0, Math.min(100, Math.round(Number(power))));
  this.emit('aim_update', { playerId, angle: p.angle, power: p.power });
}
```

Emit `weapon_selected` after validated selection. Broadcast `interface_action` only for the current player in the aiming phase and only for `panel` values `shop` or `inventory`.

- [ ] **Step 4: Send throttled local preparation**

Add `Network.updateAim` and `Network.interfaceAction`. Extend `InputHandler` with a unified aim-change callback invoked by both `setAngle` and `setPower`. In `UIScene`, update the local tank immediately, preserve turret sound only for user angle changes, and throttle network updates to at most one every 50 ms with a trailing update.

- [ ] **Step 5: Render observed controls**

Add to `#turn-panel`:

```html
<div id="observed-controls">
  <span id="observed-power"></span>
  <span id="observed-weapon"></span>
</div>
```

On authoritative aim updates, update the corresponding tank and player state. Keep local controls local. Render current player's power and weapon in the observed block for every client.

- [ ] **Step 6: Mirror active-player modals read-only**

Store every `inventory_update` by player ID. Reuse the existing card renderers with `viewPlayerId` and `readOnly` arguments. Current-player `openShop/openInventory/close*` sends `interface_action`; non-current local inventory remains local. Remote actions open the same modal with the active player's name, data, and disabled buttons. Local mirror close does not emit.

- [ ] **Step 7: Run GREEN and commit**

Run:

```bash
node --test test/game-flow.test.js
node --check server.js
node --check room.js
node --check public/src/utils/Network.js
node --check public/src/utils/InputHandler.js
node --check public/src/scenes/GameScene.js
node --check public/src/scenes/UIScene.js
```

Then:

```bash
git add server.js room.js public/src/utils/Network.js public/src/utils/InputHandler.js public/src/scenes/GameScene.js public/src/scenes/UIScene.js public/index.html public/styles.css test/game-flow.test.js
git commit -m "feat: synchronize observable player actions"
```

### Task 4: Optional per-turn wind and first-Space feedback

**Files:**
- Modify: `shared/constants.js`
- Modify: `room.js`
- Modify: `public/index.html`
- Modify: `public/src/scenes/UIScene.js`
- Modify: `test/game-flow.test.js`

**Interfaces:**
- Room setting `windChangesEachTurn: boolean`, default `false`.
- `Room.randomWind() -> number` produces a tenth-step value inside `[-maxWind,+maxWind]`.

- [ ] **Step 1: Write failing settings and turn-wind tests**

Assert the checkbox setting appears in `room_state`, is host-editable before the match, and is frozen during play. With the option false, collect two `turn_start` events in one round and assert equal wind. With it true, stub the Room random source or test `randomWind` directly and assert it is called at later turn boundaries and remains within range.

- [ ] **Step 2: Run RED**

Run: `node --test --test-name-pattern="ветер" test/game-flow.test.js`

Expected: FAIL because the boolean setting and per-turn generation do not exist.

- [ ] **Step 3: Implement and expose the setting**

Add `windChangesEachTurn: false` to room settings, accept only boolean patches, return it from `publicSettings`, and render/save the checkbox `set-wind-each-turn`. Include it in the settings summary.

- [ ] **Step 4: Apply wind at turn boundaries**

Extract `randomWind()`. Generate once in `startNewRound`. Track `turnsStartedInRound = 0`; when the option is enabled and a later turn begins, regenerate immediately before `turn_start`. Always include the authoritative wind in that event.

- [ ] **Step 5: Improve early/out-of-turn Space feedback**

Keep the existing first-press fire path. Change the rejected callback branch to show `Ход ещё не начался` when `currentPlayerId` is empty and `Сейчас ход: <name>` otherwise. Do not queue a shot.

- [ ] **Step 6: Run GREEN and commit**

Run:

```bash
node --test test/game-flow.test.js
node --check room.js
node --check public/src/scenes/UIScene.js
```

Then:

```bash
git add shared/constants.js room.js public/index.html public/src/scenes/UIScene.js test/game-flow.test.js
git commit -m "feat: add per-turn wind option"
```

### Task 5: Integrated verification and release

**Files:**
- Modify only if verification exposes an in-scope defect.

- [ ] **Step 1: Run full local verification**

```bash
git diff --check
npm test
node --check server.js
node --check room.js
node --check shared/physics.js
node --check public/src/scenes/GameScene.js
node --check public/src/scenes/UIScene.js
```

Expected: all tests pass, syntax checks are silent, and the worktree contains only expected commits.

- [ ] **Step 2: Build and run the local image**

```bash
docker build -t burned-ground:observable-turns .
docker run -d --name burned-ground-observable-turns -p 3100:3000 burned-ground:observable-turns
curl -fsS http://127.0.0.1:3100/api/health
curl -fsS http://127.0.0.1:3100/api/version
```

- [ ] **Step 3: Browser verification**

Run a two-human or human-plus-bot match and verify:

- direct Baby Missile contact removes exactly 10 HP;
- self-hit removes HP and grants no money;
- each player's first turn exposes the shop and a later turn does not;
- no common inter-round shop appears;
- off-turn aim survives and tank barrels move remotely;
- active power/weapon and mirrored modals are read-only;
- per-turn wind follows the checkbox;
- one Space press after `ВАШ ХОД` fires without opening inventory.

- [ ] **Step 4: Push and verify CI/GHCR**

Push `main`, wait for the Docker workflow to complete, pull `ghcr.io/mirivlad/burned_ground:latest`, run the pulled image on a separate local port, and verify `/api/health`, `/api/version`, and match startup. Record the commit, workflow run, and image digest.
