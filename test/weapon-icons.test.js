const test = require('node:test');
const assert = require('node:assert/strict');

const { weaponIconSvg } = require('../public/src/utils/WeaponPresentation');

test('иконки оружия возвращают заметный SVG и не теряют неизвестный профиль', () => {
  const missile = weaponIconSvg('missile');
  const nuclear = weaponIconSvg('nuclear');
  const fallback = weaponIconSvg('unknown');

  assert.match(missile, /<svg/);
  assert.match(missile, /viewBox="0 0 48 48"/);
  assert.notEqual(missile, nuclear);
  assert.match(fallback, /<svg/);
});
