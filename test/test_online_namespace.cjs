const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const scripts = {
  core: '../../core/js/pygdo.js',
  online: '../js/pygdo-online.js',
  map: '../js/pygdo-online-map.js',
};

function loadPage(order, hasMap) {
  const ready = [];
  const calls = {leaflet: 0, refresh: 0};
  const element = hasMap ? {dataset: {users: '[]'}} : null;
  const window = {
    gdo: {anotherModule: {}},
    setInterval(callback, interval) {
      assert.equal(interval, 1000);
      assert.equal(typeof callback, 'function');
      ++calls.refresh;
    },
    fetch: async () => ({text: async () => '{"data":{}}'}),
    L: {
      map(element) {
        ++calls.leaflet;
        element._leaflet_id = 1;
        return {setView: () => ({})};
      },
      tileLayer: () => ({addTo() {}}),
    },
  };
  const namespace = window.gdo;
  const anotherModule = namespace.anotherModule;
  const document = {
    addEventListener(event, callback) {
      assert.equal(event, 'DOMContentLoaded');
      ready.push(callback);
    },
    body: {classList: {add() {}, remove() {}}},
    querySelector: () => ({dataset: {onlineRefreshMs: '1000'}}),
    getElementById: id => id === 'online-map' ? element : null,
  };
  const context = vm.createContext({window, document});
  for (const name of order) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, scripts[name]), 'utf8'), context);
  }
  for (const callback of ready) callback();
  assert.equal(window.gdo, namespace);
  assert.equal(window.gdo.anotherModule, anotherModule);
  assert.equal(typeof window.gdo.online.openUsers, 'function');
  return {window, calls};
}

test('Core, roster and map can load in either order without overwriting each other', () => {
  for (const order of [['map', 'core', 'online'], ['online', 'map', 'core'], ['core', 'online', 'map']]) {
    const {window, calls} = loadPage(order, true);
    assert.deepEqual(calls, {leaflet: 1, refresh: 1});
    window.gdo.online.initMap();
    assert.equal(calls.leaflet, 1);
  }
});

test('the roster also starts when the map script or the map element is absent', () => {
  assert.deepEqual(loadPage(['online', 'core'], false).calls, {leaflet: 0, refresh: 1});
  assert.deepEqual(loadPage(['map', 'core', 'online'], false).calls, {leaflet: 0, refresh: 1});
});
