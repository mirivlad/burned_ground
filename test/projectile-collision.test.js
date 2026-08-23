const test = require('node:test');
const assert = require('node:assert/strict');

const { MAP_WIDTH } = require('../shared/constants');
const {
  calculateProjectileTrajectory,
  distanceToTankHitbox,
  segmentTankIntersection,
  simulateMirv
} = require('../shared/physics');

function flatTerrain(height = 600) {
  return Array.from({ length: MAP_WIDTH }, () => height);
}

test('быстрый снаряд останавливается на пересеченном между тиками танке', () => {
  const trajectory = calculateProjectileTrajectory({
    startX: 100,
    startY: 584,
    angle: 99,
    power: 550,
    wind: 0,
    heights: flatTerrain(),
    tanks: [{ playerId: 'target', x: 500, y: 600 }],
    shooterId: 'shooter'
  });

  const impact = trajectory.at(-1);
  const distance = distanceToTankHitbox({
    impactX: impact.x,
    impactY: impact.y,
    tankX: 500,
    tankGroundY: 600
  });

  assert.equal(distance, 0);
  assert.ok(impact.y <= 600, `точка контакта не должна быть под землей: ${impact.y}`);
});

test('попадание в грунт заканчивается на видимой поверхности', () => {
  const trajectory = calculateProjectileTrajectory({
    startX: 100,
    startY: 584,
    angle: 99,
    power: 550,
    wind: 0,
    heights: flatTerrain()
  });

  assert.ok(Math.abs(trajectory.at(-1).y - 600) <= 1,
    `эпицентр должен лежать на поверхности: ${trajectory.at(-1).y}`);
});

test('после вылета снаряд может вернуться в хитбокс стрелка', () => {
  const shooter = { playerId: 'shooter', x: 100, y: 600 };
  assert.equal(segmentTankIntersection(
    { x: 120, y: 590 },
    { x: 100, y: 590 },
    shooter
  )?.tankId, 'shooter');

  const trajectory = calculateProjectileTrajectory({
    startX: 100,
    startY: 584,
    angle: 90,
    power: 250,
    wind: 0,
    heights: flatTerrain(),
    tanks: [shooter],
    shooterId: 'shooter'
  });
  const impact = trajectory.at(-1);
  assert.equal(distanceToTankHitbox({
    impactX: impact.x,
    impactY: impact.y,
    tankX: shooter.x,
    tankGroundY: shooter.y
  }), 0);
  assert.ok(impact.y < shooter.y, 'возврат должен попасть в корпус раньше грунта');
});

test('боеголовка MIRV останавливается на хитбоксе танка до грунта', () => {
  const target = { playerId: 'target', x: 557, y: 600 };
  const result = simulateMirv({
    startX: 200,
    startY: 584,
    angle: 100,
    power: 500,
    wind: 0,
    heights: flatTerrain(),
    tanks: [
      { playerId: 'shooter', x: 200, y: 600 },
      target
    ],
    shooterId: 'shooter'
  });

  const centralImpact = result.warheads[1].impact;
  assert.equal(distanceToTankHitbox({
    impactX: centralImpact.x,
    impactY: centralImpact.y,
    tankX: target.x,
    tankGroundY: target.y
  }), 0);
  assert.ok(centralImpact.y < target.y, 'MIRV должна попасть в корпус до грунта');
});
