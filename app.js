const $=id=>document.getElementById(id);
async function call(url,opts={}){const r=await fetch(url,{...opts,headers:{'Content-Type':'application/json',...(opts.headers||{})}});const d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d;}
function msg(id,text){$(id).textContent=text;}
function formData(form){return Object.fromEntries(new FormData(form).entries());}
async function refresh(){
 const me=await call('/api/me');$('auth').hidden=me.authenticated;$('app').hidden=!me.authenticated;
 if(!me.authenticated){$('who').textContent='Not signed in';return;}
 $('who').textContent=`${me.user.username} · ${me.user.role}${me.masterActive?' · SYSTEM ACTIVE':''}`;
 $('indexPanel').hidden=!['master','admin'].includes(me.user.role);
 $('masterPanel').hidden=me.user.role!=='master';
 if(me.user.role==='master'&&me.masterUnlocked){$('adminControls').hidden=false;await loadUsers();}
 await loadSaved();
}
async function auth(url,form){try{await call(url,{method:'POST',body:JSON.stringify(formData(form))});msg('authmsg','');await refresh();}catch(e){msg('authmsg',e.message);}}
$('login').onsubmit=e=>{e.preventDefault();auth('/api/login',e.target)};
$('register').onsubmit=e=>{e.preventDefault();auth('/api/register',e.target)};
$('guest').onclick=async()=>{try{await call('/api/guest',{method:'POST',body:'{}'});await refresh();}catch(e){msg('authmsg',e.message)}};
$('logout').onclick=async()=>{await call('/api/logout',{method:'POST',body:'{}'});await refresh();};
async function search(){const q=$('q').value.trim();if(!q)return;try{const d=await call('/api/search?q='+encodeURIComponent(q));$('results').replaceChildren();if(!d.results.length){$('results').textContent='No matching indexed documents.';return;}for(const r of d.results){const el=document.createElement('article');el.className='result';const h=document.createElement('h3');h.textContent=r.name;const p=document.createElement('p');p.className='path';p.textContent=r.path;const x=document.createElement('p');x.textContent=r.excerpt;const s=document.createElement('small');s.textContent=`${r.hits} term matches`;el.append(h,p,x,s);$('results').append(el);}}catch(e){msg('globalmsg',e.message)}}
$('search').onclick=search;$('q').onkeydown=e=>{if(e.key==='Enter')search()};
$('save').onclick=async()=>{try{await call('/api/saved',{method:'POST',body:JSON.stringify({query:$('q').value})});await loadSaved();msg('globalmsg','Search saved.');}catch(e){msg('globalmsg',e.message)}};
async function loadSaved(){const d=await call('/api/saved');$('saved').replaceChildren();if(!d.items.length){$('saved').textContent='No saved searches yet.';return;}for(const item of d.items){const row=document.createElement('div');row.className='userrow';const b=document.createElement('b');b.textContent=item.query;const run=document.createElement('button');run.textContent='Search';run.onclick=()=>{$('q').value=item.query;search()};const del=document.createElement('button');del.textContent='Delete';del.className='secondary';del.onclick=async()=>{await call('/api/saved/'+item.id,{method:'DELETE'});loadSaved()};row.append(b,run,del);$('saved').append(row);}}
$('index').onclick=async()=>{try{const d=await call('/api/index',{method:'POST',body:JSON.stringify({folder:$('folder').value})});msg('indexmsg',`Indexed ${d.indexed} files.`)}catch(e){msg('indexmsg',e.message)}};
$('unlock').onclick=async()=>{try{await call('/api/master/unlock',{method:'POST',body:JSON.stringify({factor1:$('f1').value,factor2:$('f2').value,factor3:$('f3').value})});msg('mastermsg','Master unlocked.');await refresh();}catch(e){msg('mastermsg',e.message)}};
$('createUser').onsubmit=async e=>{e.preventDefault();try{await call('/api/admin/users',{method:'POST',body:JSON.stringify(formData(e.target))});e.target.reset();await loadUsers();msg('mastermsg','Account created.');}catch(x){msg('mastermsg',x.message)}};
async function loadUsers(){const d=await call('/api/admin/users');$('users').replaceChildren();for(const u of d.users){if(u.role==='master')continue;const row=document.createElement('div');row.className='userrow';const label=document.createElement('b');label.textContent=`${u.username} · ${u.role} · ${u.status}`;row.append(label);const actions=u.status==='active'?['ban','suspend']:['unban'];if(u.role==='user')actions.push('promote');if(u.role==='admin')actions.push('demote');actions.push('delete');for(const action of actions){const b=document.createElement('button');b.textContent=action;b.className=action==='delete'?'danger':'secondary';b.onclick=async()=>{if(action==='delete'&&!confirm(`Delete ${u.username}?`))return;await call('/api/admin/users/'+u.id,{method:'PATCH',body:JSON.stringify({action})});loadUsers()};row.append(b);}$('users').append(row);}}
$('lockMaster').onclick=async()=>{try{await call('/api/master/lock',{method:'POST',body:'{}'});await call('/api/logout',{method:'POST',body:'{}'});await refresh();msg('globalmsg','Master access deactivated.');}catch(e){msg('mastermsg',e.message)}};
refresh().catch(e=>msg('globalmsg',e.message));
