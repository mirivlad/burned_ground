const test = require('node:test');
const assert = require('node:assert/strict');

const { Room } = require('../room');
const { MAP_WIDTH } = require('../shared/constants');
const { distanceToTankHitbox } = require('../shared/physics');

function combatRoom() {
  const events = [];
  const io = {
    to: () => ({ emit: (event, data) => events.push({ event, data }) }),
    sockets: { sockets: new Map() }
  };
  const room = new Room(io, 'COMBAT', {
    hostSocket: null,
    hostName: 'diag',
    hostColorIdx: 0,
    config: { rounds: 1, turnMs: 60000, initialShopMs: 0, reconnectMs: 1000 }
  });

  room.phase = 'playing';
  room.turnPhase = 'aiming';
  room.wind = 0;
  room.terrain = Array(MAP_WIDTH).fill(600);
  room.players = {
    shooter: {
      id: 'shooter', name: 'shooter', hp: 100, shield: 0, isAlive: true,
      inventory: { baby_missile: 1 }, items: {}, activeWeaponId: 'baby_missile',
      angle: 90, power: 700, money: 0, kills: 0, roundWins: 0,
      roundEarned: 0, totalEarned: 0
    },
    target: {
      id: 'target', name: 'target', hp: 100, shield: 0, isAlive: true,
      inventory: { baby_missile: 1 }, items: {}, activeWeaponId: 'baby_missile',
      angle: 90, power: 700, money: 0, kills: 0, roundWins: 0,
      roundEarned: 0, totalEarned: 0
    }
  };
  room.tanks = [
    { playerId: 'shooter', x: 100, y: 600, velocityY: 0 },
    { playerId: 'target', x: 500, y: 600, velocityY: 0 }
  ];
  room.setTimer = (name, fn) => { if (name === 'resolve') fn(); };
  room.finishShot = () => {};

  return { room, events };
}

test('видимое прямое попадание Baby Missile наносит полные 10 урона', () => {
  const { room, events } = combatRoom();

  room.handleFire('shooter', { angle: 99, power: 550, weaponId: 'baby_missile' });

  const explosion = events.find(e => e.event === 'explosion')?.data;
  const shot = events.find(e => e.event === 'shot')?.data;
  const targetDamage = explosion?.damages.find(d => d.playerId === 'target');
  const authoritativeImpact = shot?.trajectory.at(-1);
  assert.equal(distanceToTankHitbox({
    impactX: authoritativeImpact.x,
    impactY: authoritativeImpact.y,
    tankX: 500,
    tankGroundY: 600
  }), 0);
  assert.equal(explosion.x, authoritativeImpact.x);
  assert.equal(explosion.y, authoritativeImpact.y);
  assert.equal(targetDamage?.damage, 10);
  assert.equal(room.players.target.hp, 90);

  room.destroyed = true;
  room.clearTimers();
});

test('самоповреждение снимает щит и HP, но не приносит денег или убийство', () => {
  const { room, events } = combatRoom();
  const self = room.players.shooter;
  self.money = 250;
  self.shield = 10;

  room.damagePlayer('shooter', 20, 'shooter', 'explosion');
  assert.equal(self.shield, 0);
  assert.equal(self.hp, 90);
  assert.ok(events.some(e => e.event === 'shield_hit' && e.data.absorbed === 10));
  assert.equal(self.money, 250);
  assert.equal(self.roundEarned, 0);
  assert.equal(self.totalEarned, 0);
  assert.equal(self.kills, 0);

  room.damagePlayer('shooter', 200, 'shooter', 'explosion');
  assert.equal(self.isAlive, false);
  assert.equal(self.money, 250);
  assert.equal(self.roundEarned, 0);
  assert.equal(self.totalEarned, 0);
  assert.equal(self.kills, 0);

  room.destroyed = true;
  room.clearTimers();
});
