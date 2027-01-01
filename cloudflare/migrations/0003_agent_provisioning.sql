-- Router agent command payloads and encrypted PPP credentials.
ALTER TABLE router_commands ADD COLUMN payload_json TEXT;
ALTER TABLE ppp_customers ADD COLUMN password_cipher TEXT;
ALTER TABLE ppp_customers ADD COLUMN provision_status TEXT NOT NULL DEFAULT 'not_assigned';
