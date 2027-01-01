'use strict';
const ROUTER_READ_COMMANDS = Object.freeze({
  identity:'/system/identity/print', resource:'/system/resource/print',
  interfaces:'/interface/print', ipAddresses:'/ip/address/print', routes:'/ip/route/print',
  dhcpServers:'/ip/dhcp-server/print', dhcpLeases:'/ip/dhcp-server/lease/print',
  hotspotServers:'/ip/hotspot/print', hotspotUsers:'/ip/hotspot/user/print',
  hotspotActive:'/ip/hotspot/active/print', hotspotProfiles:'/ip/hotspot/user/profile/print',
  pppSecrets:'/ppp/secret/print', pppActive:'/ppp/active/print', pppProfiles:'/ppp/profile/print',
  pools:'/ip/pool/print', simpleQueues:'/queue/simple/print',
  firewallFilter:'/ip/firewall/filter/print', firewallNat:'/ip/firewall/nat/print',
  firewallMangle:'/ip/firewall/mangle/print', addressLists:'/ip/firewall/address-list/print',
  dns:'/ip/dns/print', logs:'/log/print'
});
function getReadCommand(section) {
  return Object.prototype.hasOwnProperty.call(ROUTER_READ_COMMANDS, section) ? ROUTER_READ_COMMANDS[section] : null;
}
module.exports = { ROUTER_READ_COMMANDS, getReadCommand };
