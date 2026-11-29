const assert = require('node:assert/strict');
const test = require('node:test');

test('refreshes online users and guests without adding stream viewers', async () => {
    const node = {nodeValue: 'Online\u00a0(12+1)'};
    const link = {dataset: {onlineCounter: '12', onlineGuests: '1', onlineCountUrl: '/count'}};
    global.window = {};
    global.NodeFilter = {SHOW_TEXT: 4};
    global.document = {
        addEventListener() {},
        querySelector: () => link,
        createTreeWalker: () => ({currentNode: node, nextNode: (() => { let first = true; return () => { const result = first; first = false; return result; }; })()}),
    };
    global.fetch = async () => ({ok: true, json: async () => ({data: {users: 13, guests: 2, stream_viewers: 4}})});
    require('../js/pygdo-online.js');
    await window.gdo.online.refreshCount();
    assert.equal(node.nodeValue, 'Online\u00a0(13+2)');
    assert.equal(link.dataset.onlineViewers, undefined);
});
