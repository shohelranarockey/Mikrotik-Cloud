'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ROUTER_READ_COMMANDS,getReadCommand}=require('../src/routeros/commands');
test('core ISP read sections are allowlisted',()=>{
 for(const s of ['resource','interfaces','hotspotUsers','hotspotActive','pppSecrets','pppActive','simpleQueues','firewallNat']) assert.ok(getReadCommand(s).startsWith('/'));
});
test('unknown and injected commands are rejected',()=>{
 assert.equal(getReadCommand('removeAll'),null);
 assert.equal(getReadCommand('/system/reboot'),null);
 assert.equal(getReadCommand('__proto__'),null);
});
test('allowlist is immutable',()=>assert.equal(Object.isFrozen(ROUTER_READ_COMMANDS),true));
