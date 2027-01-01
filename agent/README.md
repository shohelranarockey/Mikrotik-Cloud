# Secure MikroTik Router Agent

This agent makes an **outbound HTTPS connection** to MikroTik Cloud and connects to RouterOS from the same LAN. Do not expose RouterOS API ports to the public internet.

## Install on a trusted Linux host in the router LAN

1. Install Node.js 20 or newer.
2. Copy this folder to the host and run `npm install`.
3. Copy `routers.example.json` to `routers.json`; replace the key with the Router ID shown by the dashboard/API and set the router's LAN IP and dedicated API account.
4. In the cloud dashboard session, issue an agent token for that router:
   `POST /api/routers/ROUTER_ID/agent-token`
   with `Authorization: Bearer YOUR_USER_JWT`. Save the returned token once as `AGENT_TOKEN`.
5. Set `CLOUD_URL=https://mikrotik-cloud.shohelranarockey.workers.dev`, `AGENT_TOKEN=...` and run `npm start`.

Example environment:
```env
CLOUD_URL=https://mikrotik-cloud.shohelranarockey.workers.dev
AGENT_TOKEN=paste-the-one-time-token-here
ROUTERS_FILE=./routers.json
```

## RouterOS preparation

Create a dedicated user in Winbox → System → Users, with only the permissions needed for read-only monitoring. Enable API-SSL and permit TCP 8729 only from the agent host/LAN. Confirm the agent host can reach the router's LAN address. RouterOS versions and TLS certificates may require local certificate configuration; do not disable TLS verification or expose 8729 globally.

## Scope

The agent supports read-only monitoring, connection tests, Hotspot voucher creation, and basic PPPoE secret creation/suspend/resume. RouterOS write operations are restricted to these specific allowlisted operations; arbitrary commands are not accepted. Central RADIUS, payment gateway integration, and end-to-end production validation are not included. Test with a non-production router first.
