const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('registers the sidebar refresh interval with the shared heartbeat', () => {
    const source = fs.readFileSync(require.resolve('../js/pygdo-online.js'), 'utf8');
    const subscriptions = [];
    const window = {gdo: {heartbeat: {subscribe: (topic, interval) => subscriptions.push([topic, interval])}}};
    vm.runInNewContext(source, {document: {querySelector: () => ({dataset: {onlineRefreshMs: '500'}})}, window});
    window.gdo.online.gdo_init();
    assert.deepEqual(subscriptions, [['online', 500]]);
});

test('refreshes online users and guests without adding stream viewers', async () => {
    const node = {nodeValue: 'Online\u00a0(12+1)'};
    const link = {dataset: {onlineCounter: '12', onlineGuests: '1'}};
    const badge = {textContent: '1'};
    global.window = {};
    global.NodeFilter = {SHOW_TEXT: 4};
    global.document = {
        addEventListener() {},
        querySelector: () => link,
        getElementById: (id) => id === 'online-popup-guest-count' ? badge : null,
        createTreeWalker: () => ({currentNode: node, nextNode: (() => { let first = true; return () => { const result = first; first = false; return result; }; })()}),
    };
    require('../js/pygdo-online.js');
    window.gdo.online.refreshCount({users: 13, guests: 2, stream_viewers: 4});
    assert.equal(node.nodeValue, 'Online\u00a0(13+2)');
    assert.equal(badge.textContent, '2');
    assert.equal(link.dataset.onlineViewers, undefined);
});
