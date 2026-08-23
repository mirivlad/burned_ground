const test = require('node:test');
const assert = require('node:assert/strict');

const { Room } = require('../room');
const { GAME } = require('../shared/constants');

const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

test('таблица результатов раунда появляется после задержки', async () => {
  const events = [];
  const io = { to: () => ({ emit: (event, data) => events.push({ event, data, at: Date.now() }) }) };
  const room = new Room(io, 'DELAY', {
    hostSocket: {},
    hostName: 'Хост',
    hostColorIdx: 0,
    config: { rounds: 1, turnMs: 30000, initialShopMs: 30000, reconnectMs: 120000 }
  });
  room.phase = 'playing';
  room.round = 1;
  room.slots = [
    { kind: 'human', colorIdx: 0, playerId: 'winner' },
    { kind: 'bot', colorIdx: 1, playerId: 'loser' }
  ];
  room.players = {
    winner: { id: 'winner', name: 'Победитель', hp: 100, kills: 1, money: 500, totalEarned: 0, roundEarned: 0, roundWins: 0, isAlive: true, colorIdx: 0 },
    loser: { id: 'loser', name: 'Проигравший', hp: 0, kills: 0, money: 500, totalEarned: 0, roundEarned: 0, roundWins: 0, isAlive: false, colorIdx: 1 }
  };

  const startedAt = Date.now();
  room.endRound('winner');
  assert.equal(events.some(e => e.event === 'round_end'), false, 'таблица не должна появиться сразу');

  await wait(GAME.roundResultDelayMs + 120);
  const result = events.find(e => e.event === 'round_end');
  assert.ok(result, 'сервер не прислал результат раунда');
  assert.ok(result.at - startedAt >= GAME.roundResultDelayMs - 30);
  room.clearTimers();
});
