# Cloudflare সেটআপ (বাংলা)

এই রিপোজিটরিতে Cloudflare Workers + D1-এর জন্য প্রাথমিক backend adapter যোগ করা হয়েছে। এটি আগের Node.js/MongoDB সংস্করণকে মুছে দেয় না। দুই runtime-এর API coverage এখনো সমান নয়।

## ১. D1 database তৈরি

Cloudflare Dashboard → Workers & Pages → D1 SQL Database → Create database
- Database name: `mikrotik-cloud`
- Create করার পর database ID কপি করো।
- `cloudflare/wrangler.toml` ফাইলে `REPLACE_WITH_CLOUDFLARE_D1_DATABASE_ID` জায়গায় আসল ID বসাও।

## ২. D1 schema চালানো

Cloudflare D1 database-এর Console/Query-তে `cloudflare/schema.sql` ফাইলের সম্পূর্ণ SQL একবার চালাও।

## ৩. GitHub Secrets

GitHub repository → Settings → Secrets and variables → Actions → New repository secret:

- `CLOUDFLARE_API_TOKEN`: Workers Scripts edit এবং D1 access-সহ সীমিত Cloudflare API Token
- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account ID
- `JWT_SECRET`: দীর্ঘ random secret (কমপক্ষে 32 bytes)
- `ENCRYPTION_KEY`: 64-character hexadecimal key (32 random bytes)

কোনো secret GitHub code, issue, chat বা public message-এ লিখবে না।

## ৪. Deploy

উপরের secrets ও D1 ID বসানোর পর GitHub Actions → Deploy Cloudflare Worker → Run workflow। অথবা main branch-এ worker/cloudflare/public পরিবর্তন merge/push হলে workflow চলবে।

## বর্তমান সীমাবদ্ধতা

- Worker API-তে workspace registration/login, dashboard, router record এবং voucher generation আছে।
- RouterOS-এর live TCP API connection, voucher sync, PPPoE provisioning, central RADIUS, accounting, billing/payment, reseller/staff permissions এবং Super Admin UI এখনো সম্পূর্ণ হয়নি।
- RouterOS API-এর জন্য নিরাপদ outbound agent/tunnel architecture দরকার; Worker-এ সরাসরি credential দিয়ে router-এর public API expose করা যাবে না।
- Worker deploy হওয়ার আগে D1 ID ও GitHub secrets নিজে Dashboard-এ বসাতে হবে। এই তথ্য ছাড়া স্বয়ংক্রিয় deploy সম্ভব নয়।
- Production traffic নেওয়ার আগে security review এবং বাস্তব MikroTik hardware integration test আবশ্যক।
