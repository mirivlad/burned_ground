const test = require('node:test');
const assert = require('node:assert/strict');

const { Room } = require('../room');
const { MAP_WIDTH } = require('../shared/constants');

function shopRoom() {
  const events = [];
  const direct = [];
  const scheduled = {};
  const sockets = new Map([
    ['socket-p1', { emit: (event, data) => direct.push({ playerId: 'p1', event, data }) }],
    ['socket-p2', { emit: (event, data) => direct.push({ playerId: 'p2', event, data }) }]
  ]);
  const io = {
    to: () => ({ emit: (event, data) => events.push({ event, data }) }),
    sockets: { sockets }
  };
  const room = new Room(io, 'SHOP', {
    hostSocket: null,
    hostName: 'shop',
    hostColorIdx: 0,
    config: { rounds: 2, turnMs: 60000, initialShopMs: 30000, reconnectMs: 1000 }
  });
  room.phase = 'playing';
  room.round = 1;
  room.terrain = Array(MAP_WIDTH).fill(600);
  room.slots = [
    { kind: 'human', playerId: 'p1' },
    { kind: 'human', playerId: 'p2' }
  ];
  room.players = {
    p1: player('p1', 'socket-p1'),
    p2: player('p2', 'socket-p2')
  };
  room.tanks = [
    { playerId: 'p1', x: 100, y: 600, velocityY: 0 },
    { playerId: 'p2', x: 500, y: 600, velocityY: 0 }
  ];
  room.currentPlayerIndex = 0;
  room.setTimer = (name, fn) => { scheduled[name] = fn; };
  room.clearTimer = (name) => { delete scheduled[name]; };
  room.clearTimers = () => { Object.keys(scheduled).forEach(name => delete scheduled[name]); };
  return { room, events, direct, scheduled };
}

function player(id, socketId) {
  return {
    id,
    socketId,
    name: id,
    connected: true,
    isBot: false,
    isAlive: true,
    hp: 100,
    shield: 0,
    money: 1000,
    inventory: { baby_missile: Infinity },
    items: {},
    activeWeaponId: 'baby_missile',
    angle: 90,
    power: 50,
    kills: 0,
    roundWins: 0,
    roundEarned: 0,
    totalEarned: 0
  };
}

test('магазин доступен каждому игроку только в его первый ход раунда', () => {
  const { room, direct } = shopRoom();

  room.startTurn();
  assert.deepEqual(room.shopState(), {
    open: true,
    closesAt: room.turnStartTime + room.config.turnMs,
    round: 1,
    playerId: 'p1'
  });
  room.buyWeapon('p1', 'missile');
  assert.equal(room.players.p1.inventory.missile, 2);

  room.buyWeapon('p2', 'missile');
  assert.match(direct.at(-1).data.message, /текущему игроку/i);

  room.endTurn();
  assert.equal(room.shopState().playerId, 'p2');
  room.buyWeapon('p2', 'missile');
  assert.equal(room.players.p2.inventory.missile, 2);

  room.endTurn();
  assert.equal(room.shopState().open, false, 'повторный ход в том же раунде уже без магазина');
  room.buyWeapon('p1', 'heavy_shot');
  assert.match(direct.at(-1).data.message, /первый ход/i);
});

test('между раундами не открывается общий магазин', () => {
  const { room, events, scheduled } = shopRoom();

  room.endRound('p1');
  scheduled.roundResult();

  const commonOpen = events.find(({ event, data }) =>
    event === 'shop_state' && data.open && data.playerId == null);
  assert.equal(commonOpen, undefined);
});

test('снапшот сохраняет подготовленный прицел и открытый интерфейс текущего игрока', () => {
  const { room } = shopRoom();
  room.startTurn();

  room.updateAim('p2', { angle: 137, power: 42 });
  room.interfaceAction('p1', { panel: 'inventory', open: true });

  const snapshot = room.gameSnapshot();
  const prepared = snapshot.players.find(player => player.id === 'p2');
  assert.equal(prepared.angle, 137);
  assert.equal(prepared.power, 42);
  assert.deepEqual(snapshot.interface, { playerId: 'p1', panel: 'inventory' });
  assert.ok(snapshot.inventories.some(entry => entry.playerId === 'p1'));
});
