# Cloudflare Worker adapter

This is an incremental D1-backed adapter for the existing dashboard API.

Implemented: health, registration/login, authenticated identity, tenant dashboard counts, tenant-scoped router records, encrypted router API credential storage, and voucher batch generation/listing.

Not implemented in this adapter: RouterOS TCP operations, voucher synchronization, PPPoE provisioning, RADIUS authentication/accounting, billing, reseller/staff administration, and Super Admin operations. The Node.js runtime remains available and has broader current functionality.

The dashboard UI is shared from `public/`. The Worker API is intentionally not presented as feature-equivalent to the Node.js server. Use a secure outbound router agent/tunnel before enabling live RouterOS operations.
