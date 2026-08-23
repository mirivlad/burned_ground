# Observable Turn State, Persistent Aiming, and Per-Turn Wind Design

## Scope

This change makes network play resemble players sharing one computer without preventing local preparation:

- every player's angle, power, and selected weapon are saved when changed, including outside that player's turn;
- all clients see every tank's barrel movement;
- the active player's power and weapon are shown read-only to everyone;
- when the active player opens the shop or inventory, all other clients mirror the same modal without interactive controls;
- purchases, weapon selection, and item use appear immediately for observers;
- the host can enable wind changes between turns;
- the first Space press after an authoritative `turn_start` must fire without requiring another UI action.

The cursor is never transmitted. A player cannot interact with another player's mirrored interface.

## Local Preparation and Observation

The local angle, power, and weapon controls always belong to the local player. They remain editable while another player is taking a turn, so a player can prepare a future shot.

Observation is rendered separately:

- angle changes rotate the corresponding tank barrel on the field;
- the active-player panel shows that player's current power and selected weapon;
- mirrored shop and inventory modals reproduce the active player's visible state but disable purchasing, selection, item use, and closing actions that would be sent as the active player;
- the local player can close a mirrored modal locally, but this does not send an action or close it for anyone else.

If a non-active player opens their own inventory while preparing, it remains local and is not mirrored. Only interface actions from the authoritative current player are broadcast as shared turn actions.

## Network State

The client sends bounded control updates when its local values change:

- `aim_update`: angle and power;
- existing `select_weapon`: selected weapon;
- `interface_action`: active player opened or closed shop/inventory.

Aim updates are throttled client-side and clamped server-side. The server accepts them from living participants during a match even outside their turn, stores them on the player, and broadcasts the authoritative value. Spectators cannot publish control state.

Weapon selection remains allowed outside the player's turn when that weapon exists in the player's inventory. The resulting inventory state is broadcast and stored for observers and reconnect snapshots.

Interface actions are broadcast only when they come from the current player during the aiming phase. The server does not trust a client-supplied player ID.

Reconnect snapshots include the saved aim, power, weapon, inventories needed for the active mirrored view, and the current shared modal state. Transient cursor position is not part of the protocol.

## Mirrored Modals

The same shop and inventory card rendering is reused with an explicit read-only mode. This avoids maintaining a second visual implementation.

In read-only mode:

- the modal title identifies the active player;
- all action buttons are disabled;
- counts, money, shield, selected weapon, and item use update from server events;
- local keyboard shortcuts cannot trigger remote actions;
- closing the mirror affects only the observer's display.

When the active player closes the modal or ends the turn, the mirror closes for observers. The observer can continue changing their own saved angle and power with their local controls when no mirrored modal covers them.

## Persistent Aim and Power

Angle and power are player state, not turn-local UI state. Changes made outside the player's turn are stored immediately. `turn_start` restores the saved values without resetting them to defaults.

The firing request still carries angle and power. The server validates them against the stored authoritative values and uses the request values only after clamping and updating the same player state. This preserves compatibility while preventing separate saved and fired values.

## Wind Setting

Room settings gain `windChangesEachTurn`, exposed as a host checkbox labelled `Ветер меняется каждый ход`.

- unchecked: wind is generated once at round start and remains fixed for that round, matching current behavior;
- checked: the round-start value is used for the first turn, then wind is independently regenerated before every later turn in the configured `-maxWind…+maxWind` range;
- the new value may equal the previous value, so no artificial forced change is applied;
- the authoritative value is included in every `turn_start`, used by bots and projectile physics, and rendered for all clients.

The option is frozen with the other match settings after the match begins.

## First-Space Diagnostic and UX Contract

Two clean container runs confirm that the first Space press works immediately once `ВАШ ХОД` is visible: the client switches to `ВЫСТРЕЛ...` without opening inventory. Focus remains on the document body, so the reproduced path does not show a focus or `fireLocked` defect.

The remaining silent case is an early Space press before the client has received an authoritative first `turn_start`; at that point `currentPlayerId` may still be empty. Opening inventory can hide this timing by delaying the next attempt until the turn starts.

The client will therefore:

- keep firing gated by authoritative turn ownership;
- display `Ход ещё не начался` instead of silently ignoring Space during the transition;
- display the active player's name when Space is pressed during another player's turn;
- unlock firing on every `turn_start` before processing user input;
- include a browser regression check that presses Space once, without opening any modal, immediately after `ВАШ ХОД` appears.

No queued shot is introduced: a Space press before the player's turn must not fire automatically later.

## Verification

Automated and browser checks must prove:

- off-turn angle and power updates survive until the player's next turn;
- every client rotates the correct tank and observes the active player's power and weapon;
- inactive players can keep editing their own controls;
- only the current player's shop/inventory open and close actions are mirrored;
- mirrored controls cannot produce purchases, item use, selection, or fire events;
- reconnect restores the current observable state;
- wind is constant through a round when the checkbox is off;
- wind is regenerated at later turn boundaries when it is on and always stays inside the configured range;
- the first Space press after `turn_start` fires once with no inventory interaction;
- an early or out-of-turn Space press produces an explanatory message and never queues a shot.
