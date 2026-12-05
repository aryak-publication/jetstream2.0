'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = __dirname;
const DATA = path.join(ROOT, 'data');
const DB_FILE = path.join(DATA, 'db.json');
const INDEX_FILE = path.join(DATA, 'index.json');
const SETUP_FILE = path.join(DATA, 'master-setup.txt');
const SESSION_MS = 1000 * 60 * 60 * 24 * 7;
const ALLOWED = new Set(['.txt','.md','.html','.htm','.json','.csv','.log']);
fs.mkdirSync(DATA, {recursive:true});

function randomToken(){ return crypto.randomBytes(32).toString('hex'); }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  return {salt, hash:crypto.scryptSync(password, salt, 64).toString('hex')};
}
function verifyPassword(password, record) {
  if (!record || typeof password !== 'string') return false;
  const candidate = crypto.scryptSync(password, record.salt, 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(record.hash,'hex'));
}
function load(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file,'utf8')); } catch { return fallback; }
}
function save(file, value) {
  const temp = file + '.tmp';
  fs.writeFileSync(temp, JSON.stringify(value,null,2), {mode:0o600});
  fs.renameSync(temp,file);
}
function db(){ return load(DB_FILE,{users:[],sessions:{},masterActive:false,saved:{},audit:[]}); }
function writeDb(d){ save(DB_FILE,d); }
function factors() {
  let values = [process.env.MASTER_FACTOR_1,process.env.MASTER_FACTOR_2,process.env.MASTER_FACTOR_3];
  if(values.every(Boolean)) return values;
  if(!fs.existsSync(SETUP_FILE)){
    values = values.map(v=>v || randomToken().slice(0,16));
    fs.writeFileSync(SETUP_FILE,`JETSTREAM ONE-TIME MASTER SETUP\nUsername: master\nFactor 1: ${values[0]}\nFactor 2: ${values[1]}\nFactor 3: ${values[2]}\n\nKeep this file private. Delete it after securely saving the factors.\n`,{mode:0o600});
  } else {
    const raw=fs.readFileSync(SETUP_FILE,'utf8');
    values=values.map((v,i)=>v || (raw.match(new RegExp(`Factor ${i+1}: (.+)`))||[])[1]);
  }
  return values;
}
const masterFactors=factors();
let state=db();
if(!state.users.some(u=>u.username==='master')){
  const p=hashPassword(randomToken());
  state.users.push({id:'master',username:'master',role:'master',password:p,createdAt:new Date().toISOString(),status:'active'});
  writeDb(state);
}
function audit(d,actor,action,target=''){ d.audit.unshift({at:new Date().toISOString(),actor,action,target}); d.audit=d.audit.slice(0,500); }
function send(res,status,obj){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj));}
function fail(res,status,message){send(res,status,{ok:false,error:message});}
function body(req){return new Promise((resolve,reject)=>{let s='';req.on('data',c=>{s+=c;if(s.length>100000)reject(new Error('Request too large'));});req.on('end',()=>{try{resolve(JSON.parse(s||'{}'));}catch{reject(new Error('Invalid JSON'));}});req.on('error',reject);});}
function cookie(req,name){const all=(req.headers.cookie||'').split(';').map(x=>x.trim());const item=all.find(x=>x.startsWith(name+'='));return item?decodeURIComponent(item.slice(name.length+1)):'';}
function current(req,d){const token=cookie(req,'jetstream_session');const s=d.sessions[token];if(!s||s.expires<Date.now()){if(s)delete d.sessions[token];return null;}const u=d.users.find(x=>x.id===s.userId);return u&&u.status==='active'?{user:u,token}:null;}
function setSession(res,d,user){const token=randomToken();d.sessions[token]={userId:user.id,expires:Date.now()+SESSION_MS,masterUnlocked:false};writeDb(d);res.setHeader('Set-Cookie',`jetstream_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS/1000}`);}
function requireUser(req,res,d){const auth=current(req,d);if(!auth){fail(res,401,'Please sign in again.');return null;}if(!d.masterActive && auth.user.role!=='master'){fail(res,423,'Jetstream is locked because the Master Account is inactive.');return null;}return auth;}
function requireMaster(req,res,d){const a=requireUser(req,res,d);if(!a)return null;if(a.user.role!=='master'){fail(res,403,'Master Account permission required.');return null;}const s=d.sessions[a.token];if(!s.masterUnlocked){fail(res,423,'Complete all three Master security barriers first.');return null;}return a;}
function normalizeUsername(v){return String(v||'').trim().toLowerCase();}
function safeFolder(input){const p=path.resolve(String(input||''));if(!fs.existsSync(p)||!fs.statSync(p).isDirectory())throw Error('Folder does not exist or is not a directory.');return p;}
function walk(dir,base,out){for(const ent of fs.readdirSync(dir,{withFileTypes:true})){const full=path.join(dir,ent.name);if(ent.isSymbolicLink())continue;if(ent.isDirectory())walk(full,base,out);else if(ent.isFile()&&ALLOWED.has(path.extname(ent.name).toLowerCase())){const st=fs.statSync(full);if(st.size>2*1024*1024)continue;out.push({id:full,name:ent.name,relative:path.relative(base,full),content:fs.readFileSync(full,'utf8').slice(0,500000),updatedAt:st.mtime.toISOString()});}}}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,`http://${req.headers.host||'localhost'}`);
  if(req.method==='GET'&&url.pathname==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(fs.readFileSync(path.join(ROOT,'public','index.html')));}
  if(req.method==='GET'&&url.pathname.startsWith('/assets/')){const f=path.join(ROOT,'public',path.basename(url.pathname));if(!fs.existsSync(f))return fail(res,404,'Not found');res.writeHead(200,{'Content-Type':f.endsWith('.css')?'text/css':'text/javascript'});return res.end(fs.readFileSync(f));}
  let d=db();
  try {
    if(req.method==='POST'&&url.pathname==='/api/register'){
      const b=await body(req),username=normalizeUsername(b.username),password=String(b.password||'');
      if(!/^[a-z0-9_]{3,24}$/.test(username))return fail(res,400,'Username must be 3–24 letters, numbers or underscores.');
      if(password.length<10)return fail(res,400,'Password must be at least 10 characters.');
      if(d.users.some(u=>u.username===username))return fail(res,409,'Username already exists.');
      const u={id:crypto.randomUUID(),username,role:'user',password:hashPassword(password),status:'active',createdAt:new Date().toISOString()};
      d.users.push(u);audit(d,username,'registered');writeDb(d);setSession(res,d,u);return send(res,200,{ok:true,user:{username,role:u.role}});
    }
    if(req.method==='POST'&&url.pathname==='/api/login'){
      const b=await body(req),username=normalizeUsername(b.username),u=d.users.find(x=>x.username===username);
      if(!u||!verifyPassword(String(b.password||''),u.password))return fail(res,401,'Incorrect username or password.');
      if(u.status!=='active')return fail(res,403,'This account is banned or suspended.');
      setSession(res,d,u);return send(res,200,{ok:true,user:{username:u.username,role:u.role}});
    }
    if(req.method==='POST'&&url.pathname==='/api/guest'){
      const u={id:'guest-'+crypto.randomUUID(),username:'guest-'+crypto.randomBytes(3).toString('hex'),role:'guest',status:'active'};
      d.users.push(u);audit(d,u.username,'guest session');writeDb(d);setSession(res,d,u);return send(res,200,{ok:true,user:{username:u.username,role:u.role}});
    }
    if(req.method==='POST'&&url.pathname==='/api/logout'){
      const t=cookie(req,'jetstream_session');delete d.sessions[t];writeDb(d);res.setHeader('Set-Cookie','jetstream_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');return send(res,200,{ok:true});
    }
    if(req.method==='GET'&&url.pathname==='/api/me'){
      const a=current(req,d);if(!a)return send(res,200,{authenticated:false,masterActive:d.masterActive});
      return send(res,200,{authenticated:true,user:{username:a.user.username,role:a.user.role},masterActive:d.masterActive,masterUnlocked:!!d.sessions[a.token].masterUnlocked});
    }
    if(req.method==='POST'&&url.pathname==='/api/master/unlock'){
      const a=current(req,d);if(!a||a.user.role!=='master')return fail(res,403,'Sign in as master first.');
      const b=await body(req),given=[b.factor1,b.factor2,b.factor3].map(String);
      if(!masterFactors.every((v,i)=>v&&crypto.timingSafeEqual(Buffer.from(v),Buffer.from(given[i]||''))))return fail(res,401,'One or more security barriers failed.');
      d.sessions[a.token].masterUnlocked=true;d.masterActive=true;audit(d,'master','unlocked Master Account');writeDb(d);return send(res,200,{ok:true,masterActive:true});
    }
    if(req.method==='POST'&&url.pathname==='/api/master/lock'){
      const a=requireMaster(req,res,d);if(!a)return;d.masterActive=false;for(const s of Object.values(d.sessions))s.masterUnlocked=false;audit(d,'master','deactivated access');writeDb(d);return send(res,200,{ok:true,masterActive:false});
    }
    if(req.method==='GET'&&url.pathname==='/api/admin/users'){
      const a=requireMaster(req,res,d);if(!a)return;return send(res,200,{users:d.users.map(({id,username,role,status,createdAt})=>({id,username,role,status,createdAt}))});
    }
    if(req.method==='POST'&&url.pathname==='/api/admin/users'){
      const a=requireMaster(req,res,d);if(!a)return;const b=await body(req),username=normalizeUsername(b.username),password=String(b.password||''),role=b.role;
      if(!/^[a-z0-9_]{3,24}$/.test(username)||password.length<10||!['admin','user','guest'].includes(role))return fail(res,400,'Provide a valid username, a password of at least 10 characters, and role admin, user or guest.');
      if(d.users.some(u=>u.username===username))return fail(res,409,'Username already exists.');
      d.users.push({id:crypto.randomUUID(),username,role,status:'active',password:hashPassword(password),createdAt:new Date().toISOString()});audit(d,'master','created account',username);writeDb(d);return send(res,200,{ok:true});
    }
    if(req.method==='PATCH'&&url.pathname.startsWith('/api/admin/users/')){
      const a=requireMaster(req,res,d);if(!a)return;const id=decodeURIComponent(url.pathname.split('/').pop()),target=d.users.find(u=>u.id===id);
      if(!target||target.role==='master')return fail(res,404,'Account not found or protected.');
      const b=await body(req);
      if(b.action==='delete'){d.users=d.users.filter(u=>u.id!==id);for(const [t,s] of Object.entries(d.sessions))if(s.userId===id)delete d.sessions[t];}
      else if(b.action==='ban'||b.action==='suspend')target.status=b.action;
      else if(b.action==='unban'||b.action==='restore')target.status='active';
      else if(b.action==='promote'&&target.role==='user')target.role='admin';
      else if(b.action==='demote'&&target.role==='admin')target.role='user';
      else return fail(res,400,'Unsupported account action.');
      audit(d,'master',b.action,target.username);writeDb(d);return send(res,200,{ok:true});
    }
    const a=requireUser(req,res,d);if(!a)return;
    if(req.method==='POST'&&url.pathname==='/api/index'){
      if(!['master','admin'].includes(a.user.role))return fail(res,403,'Only Master or Admin can index folders.');
      const b=await body(req),folder=safeFolder(b.folder),docs=[];walk(folder,folder,docs);save(INDEX_FILE,docs);return send(res,200,{ok:true,indexed:docs.length});
    }
    if(req.method==='GET'&&url.pathname==='/api/search'){
      const q=(url.searchParams.get('q')||'').trim().toLowerCase();if(!q)return send(res,200,{results:[]});
      const terms=q.split(/\s+/).filter(Boolean),docs=load(INDEX_FILE,[]);
      const results=docs.map(doc=>{const text=(doc.name+' '+doc.relative+' '+doc.content).toLowerCase();const hits=terms.reduce((n,t)=>n+text.split(t).length-1,0);const pos=text.indexOf(terms[0]);return {name:doc.name,path:doc.relative,hits,excerpt:pos<0?'':doc.content.slice(Math.max(0,pos-80),pos+220).replace(/\s+/g,' ')};}).filter(x=>x.hits).sort((x,y)=>y.hits-x.hits).slice(0,50);
      return send(res,200,{results});
    }
    if(req.method==='GET'&&url.pathname==='/api/saved'){
      return send(res,200,{items:(d.saved[a.user.id]||[])});
    }
    if(req.method==='POST'&&url.pathname==='/api/saved'){
      const b=await body(req),q=String(b.query||'').trim();if(!q)return fail(res,400,'Search text is required.');
      d.saved[a.user.id]=d.saved[a.user.id]||[];d.saved[a.user.id].unshift({id:crypto.randomUUID(),query:q,savedAt:new Date().toISOString()});d.saved[a.user.id]=d.saved[a.user.id].slice(0,200);writeDb(d);return send(res,200,{ok:true});
    }
    if(req.method==='DELETE'&&url.pathname.startsWith('/api/saved/')){
      const id=url.pathname.split('/').pop();d.saved[a.user.id]=(d.saved[a.user.id]||[]).filter(x=>x.id!==id);writeDb(d);return send(res,200,{ok:true});
    }
    return fail(res,404,'Not found.');
  } catch(e){return fail(res,400,e.message||'Request failed.');}
});
server.listen(PORT,HOST,()=>console.log(`Jetstream running at http://${HOST}:${PORT}`));
