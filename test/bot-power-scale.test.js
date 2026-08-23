const test = require('node:test');
const assert = require('node:assert/strict');

const { MAP_WIDTH, POWER } = require('../shared/constants');
const { solveShot } = require('../bot');

test('бот подбирает мощность на новой шкале для прежней дальности', () => {
  const solution = solveShot(
    Array(MAP_WIDTH).fill(600),
    0,
    { x: 100, y: 584 },
    { x: 500, y: 592 }
  );

  assert.ok(solution.power > 100, `ожидалась шкала 0–${POWER.max}, получено ${solution.power}`);
  assert.ok(solution.power <= POWER.max);
});
