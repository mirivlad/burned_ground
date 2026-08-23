const test = require('node:test');
const assert = require('node:assert/strict');

const { WEAPONS } = require('../shared/weapons');

test('каждое оружие объявляет полный профиль представления', () => {
  for (const weapon of Object.values(WEAPONS)) {
    assert.ok(weapon.presentation, `${weapon.id}: нет presentation`);
    assert.match(weapon.presentation.icon, /^[a-z_]+$/, `${weapon.id}: нет icon`);
    assert.match(weapon.presentation.projectile, /^[a-z_]+$/, `${weapon.id}: нет projectile`);
    assert.match(weapon.presentation.explosion, /^[a-z_]+$/, `${weapon.id}: нет explosion`);
    assert.match(weapon.presentation.sound, /^[a-z_]+$/, `${weapon.id}: нет sound`);
    assert.ok(Number.isInteger(weapon.presentation.effectMs), `${weapon.id}: effectMs должен быть целым`);
    assert.ok(weapon.presentation.effectMs >= 0 && weapon.presentation.effectMs <= 2500,
      `${weapon.id}: effectMs выходит за допустимый интервал`);
  }
});
