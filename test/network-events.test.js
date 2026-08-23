const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('клиентский Network пересылает shop_state в UI', () => {
  const socketHandlers = {};
  const socket = {
    on(event, handler) { socketHandlers[event] = handler; },
    emit() {},
    disconnect() { return this; },
    connect() { return this; }
  };
  const storage = new Map();
  const context = {
    window: {},
    console,
    fetch,
    io: () => socket,
    localStorage: {
      getItem: key => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key)
    }
  };
  vm.createContext(context);
  const source = fs.readFileSync(path.join(__dirname, '../public/src/utils/Network.js'), 'utf8');
  vm.runInContext(source, context);

  const network = context.window.network;
  let received = null;
  network.on('shop_state', data => { received = data; });
  network.connect();

  assert.equal(typeof socketHandlers.shop_state, 'function');
  socketHandlers.shop_state({ open: true, playerId: 'p1' });
  assert.deepEqual(received, { open: true, playerId: 'p1' });
});

