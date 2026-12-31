import 'dotenv/config';
import fs from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { RouterOSAPI } = require('node-routeros');

const cloud = (process.env.CLOUD_URL || '').replace(/\/$/, '');
const token = process.env.AGENT_TOKEN || '';
const configPath = process.env.ROUTERS_FILE || './routers.json';
if (!cloud || !token) throw new Error('Set CLOUD_URL and AGENT_TOKEN');
const routers = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(path, options = {}) {
  const response = await fetch(cloud + path, { ...options, headers: {
    authorization: 'Bearer ' + token, 'content-type': 'application/json', ...(options.headers || {})
  }});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Cloud request failed');
  return data;
}
async function run(command) {
  const router = routers[command.router_id];
  if (!router) throw new Error('Router is not configured on this agent');
  const client = new RouterOSAPI({ host: router.host, user: router.username, password: router.password,
    port: Number(router.port || 8729), timeout: 10, tls: router.tls !== false });
  try {
    await client.connect();
    if (command.action === 'test') {
      const identity = await client.write('/system/identity/print');
      const resource = await client.write('/system/resource/print');
      return { identity: identity?.[0]?.name || '', version: resource?.[0]?.version || '' };
    }
    const allow = {
      identity:'/system/identity/print', resource:'/system/resource/print', interfaces:'/interface/print',
      ipAddresses:'/ip/address/print', routes:'/ip/route/print', dhcpServers:'/ip/dhcp-server/print',
      dhcpLeases:'/ip/dhcp-server/lease/print', hotspotServers:'/ip/hotspot/print',
      hotspotUsers:'/ip/hotspot/user/print', hotspotActive:'/ip/hotspot/active/print',
      hotspotProfiles:'/ip/hotspot/user/profile/print', pppSecrets:'/ppp/secret/print',
      pppActive:'/ppp/active/print', pppProfiles:'/ppp/profile/print', pools:'/ip/pool/print',
      simpleQueues:'/queue/simple/print', firewallFilter:'/ip/firewall/filter/print',
      firewallNat:'/ip/firewall/nat/print', firewallMangle:'/ip/firewall/mangle/print',
      addressLists:'/ip/firewall/address-list/print', dns:'/ip/dns/print', logs:'/log/print'
    };
    const path = allow[command.section];
    if (!path) throw new Error('Section is not allowed');
    const data = await client.write(path);
    return { section: command.section, data: Array.isArray(data) ? data : [] };
  } finally { try { await client.close(); } catch {} }
}
console.log('MikroTik Cloud secure outbound agent started');
while (true) {
  try {
    const next = await api('/api/agent/next');
    if (!next.command) { await sleep(2500); continue; }
    const c = next.command;
    try {
      const result = await run(c);
      await api('/api/agent/result', { method:'POST', body:JSON.stringify({id:c.id,ok:true,result}) });
    } catch (error) {
      await api('/api/agent/result', { method:'POST', body:JSON.stringify({id:c.id,ok:false,error:String(error.message || error)}) });
    }
  } catch (error) {
    console.error('Agent loop:', error.message);
    await sleep(5000);
  }
}
