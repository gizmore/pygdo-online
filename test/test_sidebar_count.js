const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');

test('polling accepts 500 ms and rejects shorter intervals', () => {
    const source = fs.readFileSync(require.resolve('../js/pygdo-online.js'), 'utf8');
    for (const [value, expected] of [['499', []], ['500', [500]], ['1000', [1000]]]) {
        const scheduled = [];
        vm.runInNewContext(source, {
            document: {
                addEventListener: (_, callback) => callback(),
                querySelector: () => ({dataset: {onlineRefreshMs: value}}),
            },
            window: {setInterval: (_, interval) => scheduled.push(interval)},
        });
        assert.deepEqual(scheduled, expected);
    }
});

test('refreshes online users and guests without adding stream viewers', async () => {
    const node = {nodeValue: 'Online\u00a0(12+1)'};
    const link = {dataset: {onlineCounter: '12', onlineGuests: '1', onlineCountUrl: '/count'}};
    const badge = {textContent: '1'};
    global.window = {};
    global.NodeFilter = {SHOW_TEXT: 4};
    global.document = {
        addEventListener() {},
        querySelector: () => link,
        getElementById: (id) => id === 'online-popup-guest-count' ? badge : null,
        createTreeWalker: () => ({currentNode: node, nextNode: (() => { let first = true; return () => { const result = first; first = false; return result; }; })()}),
    };
    global.fetch = async () => ({ok: true, json: async () => ({data: {users: 13, guests: 2, stream_viewers: 4}})});
    require('../js/pygdo-online.js');
    await window.gdo.online.refreshCount();
    assert.equal(node.nodeValue, 'Online\u00a0(13+2)');
    assert.equal(badge.textContent, '2');
    assert.equal(link.dataset.onlineViewers, undefined);
});
