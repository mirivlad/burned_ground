const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

test('интерфейс принимает и показывает мощность по шкале 0–1000', () => {
  const index = read('public/index.html');
  const inputHandler = read('public/src/utils/InputHandler.js');
  const uiScene = read('public/src/scenes/UIScene.js');

  assert.match(index, /id="power-value" min="0" max="1000" value="700" step="1"/);
  assert.match(index, /id="power-slider" min="0" max="1000" value="700"/);
  assert.doesNotMatch(index, /id="power-value"[^>]*>%<\/label>/);
  assert.match(inputHandler, /const POWER_MAX = 1000/);
  assert.match(uiScene, /power: p\.power \?\? 700/);
  assert.match(uiScene, /ih\.setPower\(player\.power \?\? 700\)/);
});
