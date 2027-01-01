const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const id = () => crypto.randomUUID();
const enc = (s) => new TextEncoder().encode(s);
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")), c => c.charCodeAt(0));
async function hashPassword(password, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", enc(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2",salt,iterations:100000,hash:"SHA-256"},key,256);
  return b64(salt)+"."+b64(bits);
}
async function verifyPassword(password, stored) {
  const [s, expected] = String(stored).split(".");
  if (!s || !expected) return false;
  const actual = await hashPassword(password, unb64(s));
  return actual.split(".")[1] === expected;
}
async function signToken(user, secret) {
  const header = b64(enc(JSON.stringify({alg:"HS256",typ:"JWT"})));
  const payload = b64(enc(JSON.stringify({sub:user.id,tenant:user.tenant_id,role:user.role,exp:Math.floor(Date.now()/1000)+604800})));
  const key = await crypto.subtle.importKey("raw",enc(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sig = b64(await crypto.subtle.sign("HMAC",key,enc(header+"."+payload)));
  return header+"."+payload+"."+sig;
}
async function authenticate(request, env) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i,"");
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const key = await crypto.subtle.importKey("raw",enc(env.JWT_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
    const valid = await crypto.subtle.verify("HMAC",key,unb64(parts[2]),enc(parts[0]+"."+parts[1]));
    if (!valid) return null;
    const p = JSON.parse(new TextDecoder().decode(unb64(parts[1])));
    if (p.exp < Date.now()/1000) return null;
    const user = await env.DB.prepare("SELECT id,name,email,role,tenant_id,active FROM users WHERE id=?").bind(p.sub).first();
    return user?.active ? user : null;
  } catch { return null; }
}
async function decryptSecret(value, secret) {
  const raw = Uint8Array.from(secret.match(/[a-f0-9]{2}/gi) || [], x => parseInt(x,16));
  if (raw.length !== 32) throw new Error("ENCRYPTION_KEY must be 64 hex characters");
  const [ivPart,cipherPart] = String(value).split(".");
  const key = await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
  const plain = await crypto.subtle.decrypt({name:"AES-GCM",iv:unb64(ivPart)},key,unb64(cipherPart));
  return new TextDecoder().decode(plain);
}
async function encryptSecret(value, secret) {
  const raw = Uint8Array.from(secret.match(/[a-f0-9]{2}/gi) || [], x => parseInt(x,16));
  if (raw.length !== 32) throw new Error("ENCRYPTION_KEY must be 64 hex characters");
  const key = await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({name:"AES-GCM",iv},key,enc(value));
  return b64(iv)+"."+b64(cipher);
}
async function body(request) { try { return await request.json(); } catch { return {}; } }
async function digest(value) {
 const bytes=await crypto.subtle.digest("SHA-256",enc(value));
 return [...new Uint8Array(bytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
}
function safeUser(u) { return {id:u.id,name:u.name,email:u.email,role:u.role}; }

export default {
 async fetch(request, env) {
  const url = new URL(request.url), path = url.pathname, method = request.method;
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);
  if (method === "OPTIONS") return new Response(null,{status:204,headers:{ "access-control-allow-origin":"*", "access-control-allow-methods":"GET,POST,OPTIONS", "access-control-allow-headers":"content-type,authorization" }});
  try {
   if (path === "/api/health" && method === "GET") {
    const row = await env.DB.prepare("SELECT 1 AS ok").first();
    return json({ok:!!row,app:"MikroTik Cloud",runtime:"Cloudflare Workers",db:row?"connected":"disconnected"});
   }
   if (path === "/api/auth/register" && method === "POST") {
    const b=await body(request);
    if (!b.name || !b.workspace || !/^\S+@\S+\.\S+$/.test(b.email||"") || String(b.password||"").length<10) return json({error:"Name, workspace, valid email and 10+ character password required"},400);
    const email=String(b.email).toLowerCase(), exists=await env.DB.prepare("SELECT id FROM users WHERE email=?").bind(email).first();
    if(exists) return json({error:"Email already registered"},409);
    const userId=id(), tenantId=id(), slug=String(b.workspace).toLowerCase().replace(/[^a-z0-9]+/g,"-")+"-"+crypto.randomUUID().slice(0,6);
    const passwordHash=await hashPassword(String(b.password));
    await env.DB.batch([
      env.DB.prepare("INSERT INTO tenants(id,name,slug,owner_user_id,brand_name) VALUES(?,?,?,?,?)").bind(tenantId,b.workspace,slug,userId,b.workspace),
      env.DB.prepare("INSERT INTO users(id,tenant_id,name,email,password_hash,role) VALUES(?,?,?,?,?,'owner')").bind(userId,tenantId,b.name,email,passwordHash)
    ]);
    const user={id:userId,name:b.name,email,role:"owner",tenant_id:tenantId};
    return json({token:await signToken(user,env.JWT_SECRET),user:safeUser(user),tenant:{id:tenantId,name:b.workspace,plan:"trial"}},201);
   }
   if (path === "/api/auth/login" && method === "POST") {
    const b=await body(request), u=await env.DB.prepare("SELECT * FROM users WHERE email=? COLLATE NOCASE").bind(String(b.email||"")).first();
    if(!u || !u.active || !await verifyPassword(String(b.password||""),u.password_hash)) return json({error:"Invalid email or password"},401);
    return json({token:await signToken(u,env.JWT_SECRET),user:safeUser(u)});
   }
   if(path==="/api/agent/next" && method==="GET") {
    const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,"");
    if(!token) return json({error:"Agent token required"},401);
    const agent=await env.DB.prepare("SELECT id,router_id,tenant_id FROM router_agents WHERE token_hash=? AND active=1").bind(await digest(token)).first();
    if(!agent) return json({error:"Invalid agent token"},401);
    await env.DB.prepare("UPDATE router_agents SET last_seen=CURRENT_TIMESTAMP WHERE id=?").bind(agent.id).run();
    const command=await env.DB.prepare("SELECT id,router_id,action,section,payload_json FROM router_commands WHERE router_id=? AND status='queued' ORDER BY created_at LIMIT 1").bind(agent.router_id).first();
    if(!command) return json({command:null});
    const claim=await env.DB.prepare("UPDATE router_commands SET status='running',updated_at=CURRENT_TIMESTAMP WHERE id=? AND status='queued'").bind(command.id).run();
    if(!claim.meta.changes) return json({command:null});
    let payload={}; try { payload=JSON.parse(command.payload_json||"{}"); } catch {}
    if(payload.password_cipher) { payload.password=await decryptSecret(payload.password_cipher,env.ENCRYPTION_KEY); delete payload.password_cipher; }
    delete command.payload_json;
    return json({command:{...command,payload}});
   }
   if(path==="/api/agent/result" && method==="POST") {
    const token=(request.headers.get("authorization")||"").replace(/^Bearer\s+/i,""), agent=await env.DB.prepare("SELECT router_id,tenant_id FROM router_agents WHERE token_hash=? AND active=1").bind(await digest(token)).first();
    if(!agent) return json({error:"Invalid agent token"},401);
    const b=await body(request);
    if(!b.id) return json({error:"Command id required"},400);
    const status=b.ok?"done":"failed";
    const command=await env.DB.prepare("SELECT section,payload_json FROM router_commands WHERE id=? AND router_id=? AND status='running'").bind(b.id,agent.router_id).first();
    if(!command) return json({error:"Command not found"},404);
    const r=await env.DB.prepare("UPDATE router_commands SET status=?,result_json=?,error=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND router_id=? AND status='running'").bind(status,b.ok?JSON.stringify(b.result||{}):null,b.ok?null:String(b.error||"Agent command failed"),b.id,agent.router_id).run();
    if(r.meta.changes && command.section==="voucherSync") {
      let p={}; try { p=JSON.parse(command.payload_json||"{}"); } catch {}
      if(p.voucherId) await env.DB.prepare("UPDATE vouchers SET status=? WHERE id=? AND tenant_id=?").bind(b.ok?"synced":"failed",p.voucherId,agent.tenant_id).run();
    }
    if(r.meta.changes && ["pppProvision","pppSuspend","pppResume"].includes(command.section)) {
      let p={}; try { p=JSON.parse(command.payload_json||"{}"); } catch {}
      if(p.customerId) await env.DB.prepare("UPDATE ppp_customers SET provision_status=? WHERE id=? AND tenant_id=?").bind(b.ok?(command.section==="pppSuspend"?"suspended":"synced"):"failed",p.customerId,agent.tenant_id).run();
    }
    return json({ok:true});
   }
   const user=await authenticate(request,env);
   if(!user) return json({error:"Login required"},401);
   const tokenMatch=path.match(/^\/api\/routers\/([a-f0-9-]+)\/agent-token$/i);
   if(tokenMatch && method==="POST") {
    const router=await env.DB.prepare("SELECT id FROM routers WHERE id=? AND tenant_id=?").bind(tokenMatch[1],user.tenant_id).first();
    if(!router) return json({error:"Router not found"},404);
    const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,"0")).join("");
    await env.DB.prepare("INSERT INTO router_agents(id,router_id,tenant_id,token_hash) VALUES(?,?,?,?) ON CONFLICT(router_id) DO UPDATE SET token_hash=excluded.token_hash,active=1,last_seen=NULL").bind(id(),router.id,user.tenant_id,await digest(token)).run();
    return json({ok:true,token,warning:"Copy this token now. It cannot be viewed again."},201);
   }
   const commandMatch=path.match(/^\/api\/routers\/([a-f0-9-]+)\/commands$/i);
   if(commandMatch && method==="POST") {
    const router=await env.DB.prepare("SELECT id FROM routers WHERE id=? AND tenant_id=?").bind(commandMatch[1],user.tenant_id).first();
    if(!router) return json({error:"Router not found"},404);
    const b=await body(request), action=b.action==="test"?"test":"read";
    if(action==="read" && !["identity","resource","interfaces","ipAddresses","routes","dhcpServers","dhcpLeases","hotspotServers","hotspotUsers","hotspotActive","hotspotProfiles","pppSecrets","pppActive","pppProfiles","pools","simpleQueues","firewallFilter","firewallNat","firewallMangle","addressLists","dns","logs"].includes(b.section)) return json({error:"Unsupported read-only section"},400);
    const cid=id();
    await env.DB.prepare("INSERT INTO router_commands(id,router_id,tenant_id,action,section) VALUES(?,?,?,?,?)").bind(cid,router.id,user.tenant_id,action,action==="read"?b.section:null).run();
    return json({id:cid,status:"queued"},202);
   }
   const genericCommand=path.match(/^\\/api\\/commands\\/([a-f0-9-]+)$/i);
   if(genericCommand && method==="GET") {
    const r=await env.DB.prepare("SELECT id,status,result_json AS resultJson,error FROM router_commands WHERE id=? AND tenant_id=?").bind(genericCommand[1],user.tenant_id).first();
    return r?json({...r,result:r.resultJson?JSON.parse(r.resultJson):null}):json({error:"Command not found"},404);
   }
   const commandStatus=path.match(/^\/api\/routers\/([a-f0-9-]+)\/commands\/([a-f0-9-]+)$/i);
   if(commandStatus && method==="GET") {
    const r=await env.DB.prepare("SELECT id,status,result_json AS resultJson,error FROM router_commands WHERE id=? AND router_id=? AND tenant_id=?").bind(commandStatus[2],commandStatus[1],user.tenant_id).first();
    return r?json({...r,result:r.resultJson?JSON.parse(r.resultJson):null}):json({error:"Command not found"},404);
   }
   if(path==="/api/me" && method==="GET") {
    const tenant=await env.DB.prepare("SELECT id,name,slug,plan,status,brand_name AS brandName FROM tenants WHERE id=?").bind(user.tenant_id).first();
    if(!tenant || tenant.status!=="active") return json({error:"Workspace suspended"},403);
    return json({user:safeUser(user),tenant});
   }
   if(path==="/api/dashboard" && method==="GET") {
    const t=user.tenant_id;
    const [routers,vouchers,synced,used,tenant]=await Promise.all([
     env.DB.prepare("SELECT COUNT(*) n FROM routers WHERE tenant_id=?").bind(t).first(),
     env.DB.prepare("SELECT COUNT(*) n FROM vouchers WHERE tenant_id=?").bind(t).first(),
     env.DB.prepare("SELECT COUNT(*) n FROM vouchers WHERE tenant_id=? AND status='synced'").bind(t).first(),
     env.DB.prepare("SELECT COUNT(*) n FROM vouchers WHERE tenant_id=? AND status='used'").bind(t).first(),
     env.DB.prepare("SELECT name,plan FROM tenants WHERE id=?").bind(t).first()
    ]);
    return json({routers:routers.n,vouchers:vouchers.n,synced:synced.n,used:used.n,workspace:tenant.name,plan:tenant.plan});
   }
   if(path==="/api/routers" && method==="GET") {
    const rows=await env.DB.prepare("SELECT id,name,host,api_port AS port,username,status,identity,version,last_seen AS lastSeen,created_at AS createdAt FROM routers WHERE tenant_id=? ORDER BY created_at DESC").bind(user.tenant_id).all();
    return json(rows.results.map(r=>({...r,_id:r.id})));
   }
   if(path==="/api/routers" && method==="POST") {
    const b=await body(request);
    if(!b.name||!b.host||!b.username||!b.password) return json({error:"Router name, host, username and password required"},400);
    const rid=id(), cipher=await encryptSecret(String(b.password),env.ENCRYPTION_KEY);
    await env.DB.prepare("INSERT INTO routers(id,tenant_id,name,host,api_port,username,password_cipher) VALUES(?,?,?,?,?,?,?)").bind(rid,user.tenant_id,b.name,b.host,Number(b.port)||8729,b.username,cipher).run();
    return json({id:rid,_id:rid,name:b.name,host:b.host,status:"unknown"},201);
   }
   const routerDelete=path.match(/^\\/api\\/routers\\/([a-f0-9-]+)$/i);
   if(routerDelete && method==="DELETE") {
    const r=await env.DB.prepare("DELETE FROM routers WHERE id=? AND tenant_id=?").bind(routerDelete[1],user.tenant_id).run();
    return r.meta.changes?json({ok:true}):json({error:"Router not found"},404);
   }
   const voucherSync=path.match(/^\\/api\\/vouchers\\/([a-f0-9-]+)\\/sync$/i);
   if(voucherSync && method==="POST") {
    const v=await env.DB.prepare("SELECT id,router_id,username,password,profile,duration FROM vouchers WHERE id=? AND tenant_id=?").bind(voucherSync[1],user.tenant_id).first();
    if(!v) return json({error:"Voucher not found"},404);
    if(!v.router_id) return json({error:"Voucher has no router"},400);
    const agent=await env.DB.prepare("SELECT id FROM router_agents WHERE router_id=? AND tenant_id=? AND active=1").bind(v.router_id,user.tenant_id).first();
    if(!agent) return json({error:"Pair a Router Agent before syncing vouchers"},409);
    const cid=id(), payload={voucherId:v.id,username:v.username,password:v.password,profile:v.profile,duration:v.duration};
    await env.DB.prepare("INSERT INTO router_commands(id,router_id,tenant_id,action,section,payload_json) VALUES(?,?,?,'read','voucherSync',?)").bind(cid,v.router_id,user.tenant_id,JSON.stringify(payload)).run();
    await env.DB.prepare("UPDATE vouchers SET status='queued' WHERE id=? AND tenant_id=?").bind(v.id,user.tenant_id).run();
    return json({id:cid,status:"queued"},202);
   }
   if(path==="/api/vouchers" && method==="GET") {
    const rows=await env.DB.prepare("SELECT id,router_id AS router,batch_id AS batch,username,password,profile,duration,price,status,created_at AS createdAt FROM vouchers WHERE tenant_id=? ORDER BY created_at DESC LIMIT 500").bind(user.tenant_id).all();
    return json(rows.results.map(v=>({...v,_id:v.id})));
   }
   if(path==="/api/vouchers/generate" && method==="POST") {
    const b=await body(request), n=Number(b.quantity);
    if(!Number.isInteger(n)||n<1||n>500) return json({error:"Quantity must be 1 to 500"},400);
    const router=await env.DB.prepare("SELECT id FROM routers WHERE id=? AND tenant_id=?").bind(b.routerId,user.tenant_id).first();
    if(!router) return json({error:"Router not found"},404);
    const batch="B"+Date.now().toString(36).toUpperCase(), made=[];
    for(let i=0;i<n;i++){
     const username=(String(b.prefix||"MC").replace(/[^a-z0-9]/gi,"").slice(0,6))+crypto.randomUUID().replace(/-/g,"").slice(0,8).toUpperCase();
     const password=crypto.randomUUID().replace(/-/g,"").slice(0,8);
     made.push({id:id(),tenant_id:user.tenant_id,router_id:router.id,batch_id:batch,username,password,profile:String(b.profile||"default"),duration:String(b.duration||"1d"),price:Math.max(0,Number(b.price)||0)});
    }
    await env.DB.batch(made.map(v=>env.DB.prepare("INSERT INTO vouchers(id,tenant_id,router_id,batch_id,username,password,profile,duration,price) VALUES(?,?,?,?,?,?,?,?,?)").bind(v.id,v.tenant_id,v.router_id,v.batch_id,v.username,v.password,v.profile,v.duration,v.price)));
    return json({batch,count:made.length,vouchers:made.map(v=>({...v,_id:v.id}))},201);
   }
   if(path==="/api/ppp-customers" && method==="GET") {
    const rows=await env.DB.prepare("SELECT id,router_id AS routerId,full_name AS fullName,username,profile,monthly_fee AS monthlyFee,status,provision_status AS provisionStatus,created_at AS createdAt FROM ppp_customers WHERE tenant_id=? ORDER BY created_at DESC LIMIT 1000").bind(user.tenant_id).all();
    return json(rows.results);
   }
   if(path==="/api/ppp-customers" && method==="POST") {
    const b=await body(request), fullName=String(b.fullName||"").trim(), username=String(b.username||"").trim(), password=String(b.password||"");
    if(!fullName||!username) return json({error:"Customer name and PPP username are required"},400);
    const routerId=b.routerId||null;
    if(routerId && !await env.DB.prepare("SELECT id FROM routers WHERE id=? AND tenant_id=?").bind(routerId,user.tenant_id).first()) return json({error:"Router not found"},404);
    if(routerId && password.length<8) return json({error:"Set an 8+ character PPP password to provision on the router"},400);
    const cid=id(), cipher=password?await encryptSecret(password,env.ENCRYPTION_KEY):null, profile=String(b.profile||"default");
    try { await env.DB.prepare("INSERT INTO ppp_customers(id,tenant_id,router_id,full_name,username,profile,monthly_fee,status,password_cipher) VALUES(?,?,?,?,?,?,?,'active',?)").bind(cid,user.tenant_id,routerId,fullName,username,profile,Math.max(0,Number(b.monthlyFee)||0),cipher).run(); }
    catch(e) { if(String(e.message).includes("UNIQUE")) return json({error:"PPP username already exists in this workspace"},409); throw e; }
    if(routerId) {
      const agent=await env.DB.prepare("SELECT id FROM router_agents WHERE router_id=? AND tenant_id=? AND active=1").bind(routerId,user.tenant_id).first();
      if(agent) await env.DB.prepare("INSERT INTO router_commands(id,router_id,tenant_id,action,section,payload_json) VALUES(?,?,?,'read','pppProvision',?)").bind(id(),routerId,user.tenant_id,JSON.stringify({customerId:cid,username,password_cipher:cipher,profile})).run();
    }
    await env.DB.prepare("INSERT INTO audit_logs(id,tenant_id,user_id,action,target_type,target_id) VALUES(?,?,?,'ppp.customer.created','ppp_customer',?)").bind(id(),user.tenant_id,user.id,cid).run();
    return json({id:cid,fullName,username,profile,monthlyFee:Math.max(0,Number(b.monthlyFee)||0),status:"active",provisionStatus:routerId?"queued":"not_assigned"},201);
   }
   const pppMatch=path.match(/^\/api\/ppp-customers\/([a-f0-9-]+)$/i);
   if(pppMatch && method==="PATCH") {
    const b=await body(request), cid=pppMatch[1];
    const old=await env.DB.prepare("SELECT id,router_id,username FROM ppp_customers WHERE id=? AND tenant_id=?").bind(cid,user.tenant_id).first();
    if(!old) return json({error:"Customer not found"},404);
    const fullName=String(b.fullName||"").trim(), profile=String(b.profile||"default"), fee=Math.max(0,Number(b.monthlyFee)||0), status=["active","suspended"].includes(b.status)?b.status:"active";
    if(!fullName) return json({error:"Customer name is required"},400);
    await env.DB.prepare("UPDATE ppp_customers SET full_name=?,profile=?,monthly_fee=?,status=? WHERE id=? AND tenant_id=?").bind(fullName,profile,fee,status,cid,user.tenant_id).run();
    if(old.router_id) {
      const agent=await env.DB.prepare("SELECT id FROM router_agents WHERE router_id=? AND tenant_id=? AND active=1").bind(old.router_id,user.tenant_id).first();
      if(agent) await env.DB.prepare("INSERT INTO router_commands(id,router_id,tenant_id,action,section,payload_json) VALUES(?,?,?,'read',?,?)").bind(id(),old.router_id,user.tenant_id,status==="suspended"?"pppSuspend":"pppResume",JSON.stringify({customerId:cid,username:old.username})).run();
    }
    return json({ok:true,provisionStatus:old.router_id?"queued":"not_assigned"});
   }
   if(pppMatch && method==="DELETE") {
    const r=await env.DB.prepare("DELETE FROM ppp_customers WHERE id=? AND tenant_id=?").bind(pppMatch[1],user.tenant_id).run();
    return r.meta.changes?json({ok:true}):json({error:"Customer not found"},404);
   }
   if(path==="/api/invoices" && method==="GET") {
    const rows=await env.DB.prepare("SELECT i.id,i.customer_id AS customerId,i.invoice_no AS invoiceNo,i.amount,i.status,i.due_date AS dueDate,i.paid_at AS paidAt,i.created_at AS createdAt,p.full_name AS customerName,p.username FROM invoices i LEFT JOIN ppp_customers p ON p.id=i.customer_id WHERE i.tenant_id=? ORDER BY i.created_at DESC LIMIT 1000").bind(user.tenant_id).all();
    return json(rows.results);
   }
   if(path==="/api/invoices" && method==="POST") {
    const b=await body(request), customer=await env.DB.prepare("SELECT id,monthly_fee FROM ppp_customers WHERE id=? AND tenant_id=?").bind(b.customerId,user.tenant_id).first();
    if(!customer) return json({error:"Customer not found"},404);
    const amount=Number(b.amount??customer.monthly_fee);
    if(!Number.isFinite(amount)||amount<=0) return json({error:"Invoice amount must be greater than zero"},400);
    const invoiceId=id(), invoiceNo="INV-"+new Date().toISOString().slice(0,10).replace(/-/g,"")+"-"+crypto.randomUUID().slice(0,6).toUpperCase();
    await env.DB.prepare("INSERT INTO invoices(id,tenant_id,customer_id,invoice_no,amount,due_date) VALUES(?,?,?,?,?,?)").bind(invoiceId,user.tenant_id,customer.id,invoiceNo,amount,b.dueDate||null).run();
    return json({id:invoiceId,invoiceNo,amount,status:"unpaid",dueDate:b.dueDate||null},201);
   }
   const invoiceMatch=path.match(/^\/api\/invoices\/([a-f0-9-]+)\/paid$/i);
   if(invoiceMatch && method==="POST") {
    const r=await env.DB.prepare("UPDATE invoices SET status='paid',paid_at=CURRENT_TIMESTAMP WHERE id=? AND tenant_id=? AND status='unpaid'").bind(invoiceMatch[1],user.tenant_id).run();
    return r.meta.changes?json({ok:true,status:"paid"}):json({error:"Unpaid invoice not found"},404);
   }
   return json({error:"API route not found"},404);
  } catch(e) { console.error("MikroTik Cloud API error:", e?.stack || e); return json({error:"Server error",detail:String(e?.message || e)},500); }
 }
};