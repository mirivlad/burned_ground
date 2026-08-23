# Projectile Collision and First-Turn Shop Design

## Scope

This change closes three related gameplay contracts:

1. A projectile whose path reaches a live tank must stop at the first contact point. A visible direct hit must therefore use distance zero and full base damage.
2. The existing 30-second pre-match shop remains available to every player. In every round, each player then receives shop access during that player's own first turn, until they fire or their turn ends. There are no common inter-round shop windows.
3. A player's own explosion may damage or kill that player, but self-damage and self-kills never award money or kills.

Inventory remains available at all times. No weapon balance values change.

## Considered Approaches

### Selected: authoritative server trajectory with shared swept collision

The shared physics code resolves the earliest contact along every projectile step against terrain, map bounds, and live tank rectangles. The server passes live tank targets and excludes the shooter while the projectile leaves its own tank. For ordinary shots, the server sends the resolved trajectory to clients, which animate those authoritative points rather than independently choosing the endpoint.

This addresses both defects behind the current UX: trajectories do not stop on tanks, and the final terrain sample may lie many pixels below the visible surface.

### Rejected: increase the damage radius

A larger radius would hide some reduced-damage cases but would not make a direct hit deterministic. It would also change weapon balance and still allow projectiles to pass visibly through tanks.

### Rejected: client-only visual correction

Stopping the client animation at a tank would improve appearance while leaving server damage unchanged. That would increase, rather than remove, disagreement between the visual result and authoritative combat state.

## Projectile Collision

`shared/physics.js` will expose one trajectory calculation used by the server and available to the browser. Each simulation tick considers the segment from the current point to the next point, not only its endpoints. This prevents a fast projectile from skipping a 32×16 tank between ticks.

Collision priority is the earliest contact along that segment:

- map boundary;
- terrain surface;
- a live tank hitbox.

The impact point is appended as the final trajectory point. Terrain contact is resolved at the visible surface instead of retaining an overshooting point below ground. Tank collision uses the existing rectangular contract: `x ± tankWidth/2`, from `groundY - tankHeight` through `groundY`.

The firing tank is ignored only until the projectile has left its initial hitbox. After that, a returning projectile may collide directly with its owner. The shooter is always eligible for blast damage. Other tanks can block a projectile before it reaches a farther target.

The server remains authoritative. Ordinary `shot` events include the resolved trajectory so the browser displays the exact path and endpoint used for damage. Existing client-side calculation remains only as a compatibility fallback. MIRV warheads use the same collision primitive; weapon-specific post-impact behavior continues to start from the resolved contact point.

## Shop Lifecycle

The server shop state gains an optional eligible player ID:

- `null`: every active player may buy during the existing 30-second pre-match window;
- a player ID: only that player may buy during that player's first turn of the current round;
- closed: nobody may buy.

At the start of every round, the server resets a set of players whose first turn has started. Whenever a playable turn starts for a player absent from that set, the server marks it consumed and opens a player-scoped shop until that turn's deadline. That player may spend the shared turn timer on aiming, buying, or buying and then firing in any order that ends with the shot. The scoped shop closes when the player fires, times out, disconnects, dies, or otherwise ends the turn. Later turns for the same player in that round do not reopen it.

The existing common inter-round shop is removed. Money earned in a completed round can be spent when each player receives their first turn in the following round. A disconnected player is marked as having used the opportunity only when an actual playable turn starts for that player.

The client shows the shop button and countdown only when the local player is eligible. The server independently enforces eligibility for both weapons and items, so hidden UI cannot be bypassed with a socket message. Spectators remain ineligible.

Bots stock once when their first turn in a round starts, before choosing a shot. Opening the player-scoped shop for a human does not trigger purchases for other bots.

## Self-Damage and Rewards

Explosion damage continues to iterate over every living tank, including the shooter. Shield absorption, HP loss, death, and terrain-induced fall damage use the same paths as enemy damage.

Rewards remain conditional on `sourcePlayerId !== damagedPlayerId`:

- no per-damage money for self-damage;
- no kill money for self-kill;
- no kill counter increment for self-kill.

This existing behavior will receive explicit regression coverage because collision changes will make close-range self-hits more reliable.

## Error Handling

Rejected purchases return a reason matching the current state:

- shop closed: shop is available only before and during the first turn;
- player-scoped shop: shop is available only to the current player;
- insufficient funds: existing message remains unchanged.

Invalid or missing tank data falls back to terrain and boundary collision rather than failing a shot.

## Verification

Automated tests must prove:

- a Baby Missile whose segment enters a tank stops at contact and deals 10 damage;
- a fast segment cannot skip through the tank rectangle;
- a terrain hit ends at the surface rather than below it;
- a near miss retains radial falloff;
- the shooter is not hit by direct collision at launch but can receive blast damage;
- self-damage reduces shield/HP and awards no damage or kill money;
- the common pre-match shop remains open for 30 seconds for all players;
- each player can purchase during that player's first turn in every round;
- other players cannot purchase during the scoped window;
- firing or ending that turn closes the shop, and later turns by that player in the round cannot purchase;
- no common shop opens between rounds;
- the client uses the server trajectory and hides the shop for ineligible players.

After unit and integration tests, build and run the Docker image, play a local bot match, verify the direct-hit HP result and shop timeline in the browser, then push and confirm the GHCR workflow and pulled image.
