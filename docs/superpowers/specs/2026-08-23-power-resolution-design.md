# Power Resolution Design

## Goal

Increase the aiming control from 0–100 to 0–1000 while preserving every
existing physical maximum: 1000 is exactly the old value 100.

## Decision

The shared `POWER` constant is the single scale definition. Projectile speed
uses `power / POWER.max`, so maximum speed, gravity, wind, and weapon effects
do not change. New player defaults use 700, the equivalent of the previous
70. The UI labels the value as `0–1000`, not a percentage.

The normal keyboard step remains one new unit and Shift remains ten new units,
giving the requested tenfold precision. The numeric field remains available
for direct entry.

## Integration

Server-side fire and persisted aim updates clamp against `POWER.max`. The
client uses the same maximum for its slider and numeric field. Bot search and
its output use the new scale so bots retain their old practical range and
accuracy.

## Verification

Tests will prove that power 500 produces half the maximum launch speed, power
1000 preserves maximum speed, adjacent control values alter the impact point,
and the room accepts a 550-strength direct-hit shot without reducing it to
100. Existing collision tests will use equivalent scaled values.
