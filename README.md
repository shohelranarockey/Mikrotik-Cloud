# MikroTik Cloud

Multi-tenant ISP management platform foundation for MikroTik RouterOS, hotspot operators and resellers.

## Current implementation

- Tenant workspace registration and login (bcrypt + JWT).
- Tenant-scoped router and voucher records.
- Router API credentials encrypted at rest using AES-256-GCM.
- RouterOS connection test and hotspot-user voucher synchronization.
- Voucher batch generation (up to 500 per batch).
- Super Admin tenant overview and plan/status controls.
- RouterOS read-only network monitor for system resources, interfaces, IP addresses, routes, DHCP, Hotspot, PPP, pools, queues, firewall, DNS and logs.
- Explicit RouterOS command allowlist; clients cannot submit arbitrary RouterOS commands.
- GitHub Actions tests and JavaScript syntax checks.

## Not yet production complete

This is an incremental foundation, **not yet a complete ISP production platform**. The following still need implementation and hardware/integration testing:

- Central RADIUS authentication and accounting across multiple MikroTik routers.
- Global voucher policy, single-use enforcement across routers, expiry and quota enforcement.
- Full PPPoE customer lifecycle and automated suspension/reactivation.
- Billing, invoices, payment reconciliation and accounting reports.
- Write-capable management for RouterOS configuration (firewall, NAT, VLAN, DHCP, VPN, queues, etc.).
- Staff permissions, reseller hierarchy/commission ledger, audit trail and notifications.
- Backup/restore workflow, monitoring jobs and alerting.
- Cloudflare Workers/D1 deployment adapter and migration from the current Node.js/MongoDB runtime.
- RouterOS hardware/version compatibility testing and end-to-end tests against real devices.

The read-only monitor requires RouterOS API reachability and a dedicated least-privilege API account. Do not expose RouterOS API ports to the whole internet. Restrict access to trusted source IPs or use a secure outbound agent/tunnel design. Test on a non-production router first.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI`, `JWT_SECRET`, `ENCRYPTION_KEY`, and optional Super Admin credentials.
3. Generate an encryption key with `openssl rand -hex 32`.
4. Run `npm install`.
5. Run `npm test` and `npm run check`.
6. Run `npm start`.

## RouterOS API

The dashboard currently exposes a restricted read-only endpoint:

`GET /api/routers/:id/data/:section`

Supported sections are defined in `src/routeros/commands.js`. Unsupported sections return 404. Voucher synchronization is a separate write action.

## Deployment

The current application is a Node.js + MongoDB application. It cannot be deployed unchanged to Cloudflare Workers. A separate Worker-compatible backend and database adapter are required before Cloudflare deployment. Do not treat the existing Render blueprint as a free always-on hosting guarantee.

## Automated checks

GitHub Actions runs `npm install`, `npm test` and `npm run check` on pushes and pull requests.


## Cloudflare deployment and secure RouterOS agent

The Cloudflare Worker now includes a D1-backed outbound-agent pairing and command queue. The router agent is in `agent/`; it makes outbound HTTPS requests to the Worker and performs read-only RouterOS API calls from a host inside the router LAN. This avoids exposing RouterOS API ports to the public internet.

### Deploy

The GitHub Actions workflow applies D1 migrations and deploys the Worker when the configured branch is pushed. Check the Actions tab and the health endpoint before using the new endpoints:

`https://mikrotik-cloud.shohelranarockey.workers.dev/api/health`

### Pair a router

1. Add the router record in the dashboard.
2. Click **Pair agent** on that router. Copy the one-time token; it is not shown again.
3. On a Linux host inside that router's LAN, follow [agent/README.md](agent/README.md). Put the router ID from the dashboard in `agent/routers.json`.
4. Run the agent and use **Test via agent** or the Network Monitor in the dashboard.

The agent currently supports connection tests and allowlisted read-only monitoring. It does **not** yet provision Hotspot vouchers or PPPoE secrets, run central RADIUS, or perform billing gateway transactions. Those features require separate implementation and real-router integration tests; do not treat the platform as production-complete until those are delivered and verified.
