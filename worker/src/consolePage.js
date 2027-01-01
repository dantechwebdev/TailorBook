// Owner admin console shell, served at /admin (gallery admin lives at
// /admin/gallery and is embedded as the AI Studio content section).
// Same ADMIN_TOKEN as the gallery, remembered on this device only under
// the same localStorage key, so signing in once opens both.
//
// Sections: Overview | Tailors | AI Studio content | Usage & health.
// All numbers come from /admin/api/console/* (real D1/KV counters).
// Tailors section shows account metadata only — never customer records.

export const CONSOLE_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TailorBook — Owner Console</title>
<style>
:root{--bg:#14101f;--card:#1f1933;--text:#f3efff;--muted:#b9aede;--accent:#c9a227;--line:#352b57;--ok:#3fae6a;--warn:#d98a2b;--bad:#c75050}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--text)}
main{max-width:1100px;margin:0 auto;padding:24px 16px 48px}h1{font-size:20px;margin:4px 0}h2{font-size:16px;margin:0 0 8px}
.sub{color:var(--muted);font-size:13px;margin:0 0 12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin:16px 0}
label{display:block;font-size:13px;color:var(--muted);margin:10px 0 4px}
input,select{width:100%;padding:10px;border-radius:8px;border:1px solid var(--line);background:#17122a;color:var(--text);font-size:15px}
button{background:var(--accent);color:#17122a;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer;margin:6px 6px 0 0;font-size:14px}
button.secondary{background:transparent;color:var(--text);border:1px solid var(--line)}
button.small{padding:10px 14px;font-size:13px;margin:2px 4px 2px 0;min-height:40px}
button:disabled{opacity:.5}
.nav{display:flex;gap:8px;margin:20px 0;flex-wrap:wrap}
.nav button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:48px}
.nav svg{width:18px;height:18px;flex:none}
button,input,select{transition:border-color .15s ease,background .15s ease}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important;scroll-behavior:auto!important}}
/* Subtle, expensive-calm motion: transform/opacity only. */
@keyframes sectionIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
.section-enter{animation:sectionIn .38s cubic-bezier(.22,1,.36,1) both}
@keyframes sheetIn{from{opacity:0;transform:translateY(26px) scale(.99)}to{opacity:1;transform:translateY(0) scale(1)}}
.sheet-enter{animation:sheetIn .45s cubic-bezier(.34,1.4,.4,1) both}
.card,.stat{transition:transform .22s cubic-bezier(.22,1,.36,1),box-shadow .22s ease,border-color .22s ease}
@media(hover:hover){.stat:hover,.card:hover{transform:translateY(-2px);box-shadow:0 10px 28px rgba(0,0,0,.32);border-color:#4a3a78}}
button{transition:transform .12s ease,background .15s ease,border-color .15s ease}
button:active{transform:scale(.98)}
.stat .n{font-variant-numeric:tabular-nums}
.skeleton{display:grid;gap:12px;padding:8px 0}
.skeleton .bar{height:18px;border-radius:8px;background:#2a2145;position:relative;overflow:hidden}
.skeleton .bar::after{content:'';position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(243,239,255,.09) 50%,transparent 70%);transform:translateX(-100%);animation:shimmer 1.4s ease-in-out infinite}
@keyframes shimmer{to{transform:translateX(100%)}}
.options{display:none;margin-top:6px}.options.open{display:block}
.toggle{width:52px;height:30px;border-radius:999px;border:1px solid var(--line);background:#17122a;position:relative;cursor:pointer;padding:0;margin:0;flex:none}
.toggle::after{content:'';position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--muted);transition:left .15s ease,background .15s ease}
.toggle[aria-checked="true"]{background:var(--accent)}
.toggle[aria-checked="true"]::after{left:25px;background:#17122a}
.flagrow{display:flex;align-items:center;gap:16px;padding:16px 0;border-bottom:1px solid var(--line)}
.flagrow:last-child{border-bottom:0}
.flagrow .grow{flex:1}
.nav button{flex:1;min-width:130px;margin:0;padding:12px}
.nav button.off{background:transparent;color:var(--text);border:1px solid var(--line)}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;min-height:104px;display:flex;flex-direction:column;justify-content:center}
.stat .n{font-size:28px;font-weight:700;color:var(--accent)}
.stat .l{color:var(--muted);font-size:12px;margin-top:2px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line);vertical-align:top}
th{color:var(--muted);font-weight:600}
.badge{display:inline-block;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;color:#17122a;background:var(--warn)}
.badge.active{background:var(--ok)}.badge.suspended{background:var(--bad);color:#fff}
.badge.premium{background:var(--accent)}.badge.free{background:transparent;color:var(--muted);border:1px solid var(--line)}
.remember{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted);margin-top:10px}
.remember input{width:auto}
#msg{white-space:pre-wrap;font-size:14px;color:var(--accent);margin-top:8px}
#msg.err{color:#ff9a9a}
.empty{color:var(--muted);padding:24px;text-align:center}
.privacy{border-left:3px solid var(--accent);padding:8px 12px;color:var(--muted);font-size:13px;margin:10px 0;background:#17122a;border-radius:0 8px 8px 0}
iframe{width:100%;height:78vh;border:1px solid var(--line);border-radius:12px;background:var(--bg)}
.health{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px;font-size:13px}
.health div{padding:8px 10px;border:1px solid var(--line);border-radius:8px}
.dot{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:7px;background:var(--bad)}
.dot.on{background:var(--ok)}
@media(max-width:640px){th.hide,td.hide{display:none}}
</style></head><body><main>
<h1>TailorBook — Owner Console</h1>
<p class="sub">Private. Overview, tailor accounts, AI Studio content and usage — real numbers only.</p>

<div class="card" id="tokenCard"><h2>Admin login</h2>
<label>Admin token</label>
<input id="token" type="password" autocomplete="current-password" placeholder="ADMIN_TOKEN value">
<label class="remember"><input id="remember" type="checkbox" checked> Remember on this device (stored only in this browser)</label>
<button id="loadBtn" onclick="loginAndLoad()">Open console</button>
<button class="secondary" id="forgetBtn" onclick="forgetToken()">Forget token</button>
<div id="msg"></div></div>

<div class="nav" id="nav" style="display:none">
<button id="nav-overview" onclick="showSection('overview')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/></svg>Overview</button>
<button id="nav-tailors" class="off" onclick="showSection('tailors')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16 15.2c2.6.2 4.7 1.9 5.4 4.8"/></svg>Tailors</button>
<button id="nav-studio" class="off" onclick="showSection('studio')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/></svg>AI Studio feed</button>
<button id="nav-announcements" class="off" onclick="showSection('announcements')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 14-5v12L3 13v-2z"/><path d="M7 13v5a2 2 0 0 0 4 0v-3.5"/></svg>Announcements</button>
<button id="nav-appupdate" class="off" onclick="showSection('appupdate')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.6-6.4"/><path d="M21 3v6h-6"/></svg>App update</button>
<button id="nav-flags" class="off" onclick="showSection('flags')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 21V4"/><path d="M4 4h13l-2.5 4L17 12H4"/></svg>Feature flags</button>
<button id="nav-audit" class="off" onclick="showSection('audit')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2h9l5 5v15H6z"/><path d="M9 12h7M9 16h7"/></svg>Audit</button>
<button id="nav-usage" class="off" onclick="showSection('usage')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>Usage &amp; health</button>
</div>

<section id="section-overview" style="display:none">
<div class="stats" id="overviewStats"></div>
<div class="card" id="overviewNote"></div>
</section>

<section id="section-tailors" style="display:none">
<div class="privacy">Privacy boundary: this list shows account metadata only (email, plan, status, counts). A tailor's customer records, jobs and measurements are never shown in this console.</div>
<div class="card">
<input id="tailorSearch" type="search" placeholder="Search by email or name" oninput="debounceTailors()">
<div id="tailorsBody"></div>
</div>
<div class="card" id="tailorDetail" style="display:none"></div>
</section>

<section id="section-studio" style="display:none">
<p class="sub">Reference Gallery — post, tag, approve and retire the designs that feed AI Studio. Same admin login; the gallery opens signed in.</p>
<iframe id="galleryFrame" title="AI Studio reference gallery admin"></iframe>
</section>

<section id="section-announcements" style="display:none">
<p class="sub">Notices shown inside the app. Target who sees each one and how often; the app caps repeats per tailor.</p>
<div class="card"><h2 id="annFormTitle">New announcement</h2>
<label>Title</label><input id="annTitle" maxlength="120" placeholder="e.g. New: safe copy online">
<label>Message</label><input id="annMessage" maxlength="1000" placeholder="Short plain-language message">
<label>Show to</label>
<select id="annTarget"><option value="all">All tailors</option><option value="free">Free plan tailors</option><option value="inactive">Inactive tailors (no sign-in for 14+ days)</option></select>
<label>Starts (optional)</label><input id="annStarts" type="datetime-local">
<label>Ends (optional)</label><input id="annEnds" type="datetime-local">
<label>Show at most (times per tailor)</label><input id="annCap" type="number" min="1" max="100" value="1">
<label class="remember"><input id="annActive" type="checkbox" checked> Active (visible in the app)</label>
<button onclick="saveAnnouncement()">Save announcement</button>
<button class="secondary" id="annCancel" style="display:none" onclick="resetAnnForm()">Cancel edit</button>
</div>
<div class="card"><h2>Announcements</h2><div id="annList"></div></div>
</section>

<section id="section-appupdate" style="display:none">
<p class="sub">Controls the "update the app" prompt tailors see. This is about app versions, not premium.</p>
<div class="card"><h2>App update prompt</h2>
<label>Latest version</label><input id="updLatest" placeholder="e.g. 1.0.6">
<label>Minimum supported version (older than this must update when urgency is Required)</label><input id="updMin" placeholder="e.g. 1.0.5">
<label>Update message</label><input id="updMessage" maxlength="500" placeholder="e.g. A new TailorBook is ready with faster Studio samples.">
<label>Urgency</label>
<select id="updUrgency"><option value="optional">Optional — gentle notice</option><option value="recommended">Recommended — prompt to update</option><option value="required">Required below minimum version</option></select>
<label>Store link</label><input id="updStore" placeholder="https://play.google.com/store/apps/details?id=com.tailorbook.app">
<button onclick="saveAppUpdate()">Save app update settings</button>
<p class="sub" id="updNote" style="margin-top:10px"></p>
</div>
</section>

<section id="section-flags" style="display:none">
<p class="sub">Turn parts of TailorBook on or off for everyone. Changes apply straight away and are recorded in the audit log.</p>
<div class="card"><div id="flagsBody"></div></div>
</section>

<section id="section-audit" style="display:none">
<p class="sub">Who did what: your console actions and account sign-in events. Metadata only — no customer records, no secrets.</p>
<div class="card"><div id="auditBody"></div></div>
</section>

<section id="section-usage" style="display:none">
<div class="card"><h2>Today</h2><div class="stats" id="usageStats"></div></div>
<div class="card"><h2>Last 7 days</h2><div id="usageTable"></div></div>
<div class="card"><h2>Free-tier limits &amp; hard stops</h2><div id="limitsBody"></div></div>
<div class="card"><h2>Setup health</h2><div class="health" id="healthBody"></div>
<p class="sub" style="margin-top:10px">Presence only — secret values are never shown. Setup steps: worker/docs/cloud-setup.md.</p></div>
</section>

<script>
var LS_KEY='tailorStudioAdminToken';
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function token(){return $('token').value.trim()}
function msg(text,isErr){var m=$('msg');m.textContent=text||'';m.className=isErr?'err':''}
function fmtDate(iso){if(!iso)return '—';var d=new Date(iso);return isNaN(d)?esc(iso):d.toLocaleString()}
function num(v){return v==null?'—':v}
async function api(path,opts){
  opts=opts||{};
  var res=await fetch(path,{method:opts.method||'GET',
    headers:{'Authorization':'Bearer '+token(),'Content-Type':'application/json'},
    body:opts.body?JSON.stringify(opts.body):undefined});
  var data=null;try{data=await res.json()}catch(e){}
  if(!res.ok){
    if(res.status===401){try{localStorage.removeItem(LS_KEY)}catch(e){}}
    var err=new Error((data&&data.message)||('Request failed ('+res.status+')'));
    err.status=res.status;err.data=data;throw err;
  }
  return data;
}
function forgetToken(){
  try{localStorage.removeItem(LS_KEY)}catch(e){}
  $('token').value='';msg('Token forgotten on this device.');
}
var loaded={};
async function loginAndLoad(){
  if(!token()){msg('Enter the admin token first.',true);return}
  if($('remember').checked){try{localStorage.setItem(LS_KEY,token())}catch(e){}}
  else{try{localStorage.removeItem(LS_KEY)}catch(e){}}
  msg('Loading…');
  try{
    await loadOverview();
    $('nav').style.display='flex';
    var start=(location.hash||'').replace('#','');
    showSection(['overview','tailors','studio','announcements','appupdate','flags','audit','usage'].indexOf(start)>=0?start:'overview');
    msg('');
  }catch(e){
    msg(e.status===401?'Wrong admin token. Check the ADMIN_TOKEN secret value and try again.':e.message,true);
  }
}
function showSection(name){
  try{history.replaceState(null,'','#'+name)}catch(e){}
  ['overview','tailors','studio','announcements','appupdate','flags','audit','usage'].forEach(function(s){
    var el=$('section-'+s);
    el.style.display=s===name?'block':'none';
    $('nav-'+s).className=s===name?'':'off';
    if(s===name){el.classList.remove('section-enter');void el.offsetWidth;el.classList.add('section-enter')}
  });
  if(name==='tailors'&&!loaded.tailors)loadTailors().catch(function(e){msg(e.message,true)});
  if(name==='usage'&&!loaded.usage)loadUsage().catch(function(e){msg(e.message,true)});
  if(name==='announcements'&&!loaded.announcements)loadAnnouncements().catch(function(e){msg(e.message,true)});
  if(name==='appupdate'&&!loaded.appupdate)loadAppUpdate().catch(function(e){msg(e.message,true)});
  if(name==='flags'&&!loaded.flags)loadFlags().catch(function(e){msg(e.message,true)});
  if(name==='audit'&&!loaded.audit)loadAudit().catch(function(e){msg(e.message,true)});
  if(name==='studio'&&!loaded.studio){
    loaded.studio=true;
    $('galleryFrame').src='/admin/gallery';
  }
}
function skeleton(rows){
  var bars='';for(var i=0;i<(rows||4);i++)bars+='<div class="bar" style="width:'+(92-i*9)+'%"></div>';
  return '<div class="skeleton" aria-label="Loading">'+bars+'</div>';
}
function stat(n,label){return '<div class="stat"><div class="n">'+esc(num(n))+'</div><div class="l">'+esc(label)+'</div></div>'}
async function loadOverview(){
  var d=await api('/admin/api/console/overview');
  loaded.overview=true;
  var t=d.tailors;
  var html='';
  html+=stat(t?t.total:null,'Tailor accounts');
  html+=stat(t?t.activeToday:null,'Active today');
  html+=stat(d.samplesToday,'Studio samples today (cap '+d.globalCap+')');
  html+=stat(t?t.signupsToday:null,'Signups today');
  html+=stat(t?t.signups7d:null,'Signups last 7 days');
  html+=stat(t?t.premium:null,'Premium accounts');
  html+=stat(d.gallery?d.gallery.approved:null,'Approved gallery designs');
  html+=stat(t?t.recordsSynced:null,'Records saved online');
  $('overviewStats').innerHTML=html;
  countUpStats();
  var note='';
  if(!d.cloudConfigured){
    note='Cloud accounts are not set up yet, so tailor numbers are unavailable — Studio samples and gallery counts above are real. Finish setup in worker/docs/cloud-setup.md (AUTH_SECRET + database binding) to turn accounts on.';
  }else if(t&&t.total===0){
    note='No tailor accounts yet. When tailors create accounts in the app they will appear here and in the Tailors section.';
  }else if(t){
    note=t.verified+' verified, '+t.pending+' pending verification, '+t.suspended+' suspended, '+t.devicesLinked+' Studio devices linked to accounts.';
  }
  $('overviewNote').innerHTML='<h2>Notes</h2><p class="sub" style="margin:0">'+esc(note)+'</p>';
}
function countUpStats(){
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('#overviewStats .stat .n').forEach(function(el){
    var target=parseInt(el.textContent,10);
    if(reduce||isNaN(target)||target<=0)return;
    var start=null,duration=650;
    function frame(ts){
      if(!start)start=ts;
      var p=Math.min(1,(ts-start)/duration);
      var eased=1-Math.pow(1-p,3);
      el.textContent=Math.round(target*eased);
      if(p<1)requestAnimationFrame(frame);else el.textContent=target;
    }
    el.textContent='0';
    requestAnimationFrame(frame);
  });
}
var searchTimer=null;
function debounceTailors(){clearTimeout(searchTimer);searchTimer=setTimeout(function(){loadTailors().catch(function(e){msg(e.message,true)})},300)}
async function loadTailors(){
  if(!loaded.tailors)$('tailorsBody').innerHTML=skeleton(5);
  var q=encodeURIComponent($('tailorSearch').value.trim());
  var d=await api('/admin/api/console/tailors'+(q?'?search='+q:''));
  loaded.tailors=true;
  if(!d.cloudConfigured){
    $('tailorsBody').innerHTML='<div class="empty">'+esc(d.message)+'</div>';return;
  }
  if(!d.tailors.length){
    $('tailorsBody').innerHTML='<div class="empty">No tailor accounts yet. Accounts created in the app will appear here.</div>';return;
  }
  var rows=d.tailors.map(function(t){
    var name=t.displayName?esc(t.displayName)+'<br>':'';
    var actions='<button class="small secondary" onclick="loadDetail(\\''+t.id+'\\')">Detail</button>'
      +'<button class="small secondary" aria-expanded="false" onclick="toggleOptions(this)">Options</button><span class="options">';
    if(t.status==='suspended')actions+='<button class="small" onclick="tailorAction(\\''+t.id+'\\',\\'reactivate\\')">Reactivate</button>';
    else actions+='<button class="small secondary" onclick="tailorAction(\\''+t.id+'\\',\\'suspend\\')">Suspend</button>';
    actions+='<button class="small secondary" onclick="tailorPlan(\\''+t.id+'\\',\\''+(t.plan==='premium'?'free':'premium')+'\\')">'+(t.plan==='premium'?'Make free':'Make premium')+'</button>';
    actions+='<button class="small '+(t.updateNudge?'':'secondary')+'" onclick="tailorNudge(\\''+t.id+'\\','+(t.updateNudge?'false':'true')+')">'+(t.updateNudge?'Update prompt on':'Prompt to update app')+'</button>';
    actions+='<button class="small secondary" onclick="tailorCohort(\\''+t.id+'\\',\\''+(t.cohort==='pilot'?'general':'pilot')+'\\')">'+(t.cohort==='pilot'?'Move out of pilot':'Add to pilot')+'</button></span>';
    return '<tr><td>'+name+esc(t.email)+'</td>'
      +'<td><span class="badge '+esc(t.plan)+'">'+esc(t.plan)+'</span>'+(t.cohort==='pilot'?' <span class="badge free">pilot</span>':'')+'</td>'
      +'<td><span class="badge '+esc(t.status)+'">'+esc(t.status)+'</span></td>'
      +'<td>'+esc(num(t.samplesUsedToday))+'</td>'
      +'<td class="hide">'+esc(num(t.recordsSynced))+'</td>'
      +'<td class="hide">'+fmtDate(t.lastActiveAt||t.createdAt)+'</td>'
      +'<td>'+actions+'</td></tr>';
  }).join('');
  $('tailorsBody').innerHTML='<table><thead><tr><th>Tailor</th><th>Plan</th><th>Status</th><th>Samples today</th><th class="hide">Records online</th><th class="hide">Last active</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table>';
}
async function tailorAction(id,action){
  if(action==='suspend'&&!confirm('Suspend this tailor? They will be signed out and cannot sign in until reactivated. Their records stay saved.'))return;
  try{
    await api('/admin/api/console/tailors/'+id+'/'+action,{method:'POST'});
    loaded.tailors=false;await loadTailors();await loadOverview();
    msg(action==='suspend'?'Tailor suspended.':'Tailor reactivated.');
  }catch(e){msg(e.message,true)}
}
async function tailorPlan(id,plan){
  try{
    await api('/admin/api/console/tailors/'+id+'/plan',{method:'POST',body:{plan:plan}});
    loaded.tailors=false;await loadTailors();await loadOverview();
    msg('Plan set to '+plan+'.');
  }catch(e){msg(e.message,true)}
}
async function loadDetail(id){
  try{
    var d=await api('/admin/api/console/tailors/'+id);
    var t=d.tailor;
    var devices=t.devices.length?t.devices.map(function(dev){
      return esc(dev.platform||'device')+' · app '+esc(dev.appVersion||'?')+' · linked '+fmtDate(dev.linkedAt)+' · last seen '+fmtDate(dev.lastSeenAt);
    }).join('<br>'):'No Studio device linked yet.';
    var tables=Object.keys(t.recordsByTable);
    var records=tables.length?tables.map(function(k){return esc(k)+': '+t.recordsByTable[k]}).join(' · '):'Nothing saved online yet.';
    $('tailorDetail').style.display='block';
    $('tailorDetail').classList.remove('sheet-enter');void $('tailorDetail').offsetWidth;$('tailorDetail').classList.add('sheet-enter');
    $('tailorDetail').innerHTML='<h2>'+esc(t.displayName||t.email)+'</h2>'
      +'<p class="sub">'+esc(t.email)+' · <span class="badge '+esc(t.plan)+'">'+esc(t.plan)+'</span> <span class="badge '+esc(t.status)+'">'+esc(t.status)+'</span></p>'
      +'<table><tbody>'
      +'<tr><td>Joined</td><td>'+fmtDate(t.createdAt)+'</td></tr>'
      +'<tr><td>Last active</td><td>'+fmtDate(t.lastActiveAt)+'</td></tr>'
      +'<tr><td>Sign-in</td><td>'+(t.hasPassword?'Email + password':'')+(t.hasPassword&&t.googleLinked?' · ':'')+(t.googleLinked?'Google':'')+(t.emailVerified?' · email verified':' · email not verified')+'</td></tr>'
      +'<tr><td>Samples today</td><td>'+esc(num(t.samplesUsedToday))+'</td></tr>'
      +'<tr><td>Sessions</td><td>'+t.sessions.active+' active of '+t.sessions.total+'</td></tr>'
      +'<tr><td>Devices</td><td>'+devices+'</td></tr>'
      +'<tr><td>Records online (counts only)</td><td>'+records+'</td></tr>'
      +'</tbody></table>'
      +'<p class="sub" style="margin-top:8px">Record contents are the tailor\\'s private business data and are not shown here.</p>';
    $('tailorDetail').scrollIntoView({behavior:'smooth'});
  }catch(e){msg(e.message,true)}
}
function toggleOptions(btn){
  var box=btn.nextElementSibling;
  var open=box.classList.toggle('open');
  btn.setAttribute('aria-expanded',open?'true':'false');
}
async function tailorCohort(id,cohort){
  try{
    await api('/admin/api/console/tailors/'+id+'/cohort',{method:'POST',body:{cohort:cohort}});
    loaded.tailors=false;await loadTailors();
    msg(cohort==='pilot'?'Tailor added to the pilot group.':'Tailor moved out of the pilot group.');
  }catch(e){msg(e.message,true)}
}
async function loadFlags(){
  if(!loaded.flags)$('flagsBody').innerHTML=skeleton(6);
  var d=await api('/admin/api/console/flags');
  loaded.flags=true;
  if(!d.cloudConfigured){$('flagsBody').innerHTML='<div class="empty">'+esc(d.message)+'</div>';return}
  $('flagsBody').innerHTML=d.flags.map(function(f){
    return '<div class="flagrow"><div class="grow"><b>'+esc(f.key.replace(/_/g,' '))+'</b>'
      +'<div class="sub" style="margin:2px 0 0">'+esc(f.description)
      +(f.updatedAt?' · last changed '+fmtDate(f.updatedAt):'')+'</div></div>'
      +'<span class="badge '+(f.enabled?'active':'suspended')+'">'+(f.enabled?'on':'off')+'</span>'
      +'<button class="toggle" role="switch" aria-checked="'+f.enabled+'" aria-label="Toggle '+esc(f.key)+'" onclick="toggleFlag(\\''+f.key+'\\','+(!f.enabled)+')"></button></div>';
  }).join('');
}
async function toggleFlag(key,enabled){
  try{
    await api('/admin/api/console/flags/'+key,{method:'PATCH',body:{enabled:enabled}});
    loaded.flags=false;await loadFlags();
    msg('Feature "'+key.replace(/_/g,' ')+'" turned '+(enabled?'on':'off')+'.');
  }catch(e){msg(e.message,true)}
}
async function loadAudit(){
  if(!loaded.audit)$('auditBody').innerHTML=skeleton(6);
  var d=await api('/admin/api/console/audit?limit=100');
  loaded.audit=true;
  if(!d.cloudConfigured){$('auditBody').innerHTML='<div class="empty">Cloud database is not bound yet, so there is no audit log.</div>';return}
  if(!d.entries.length){$('auditBody').innerHTML='<div class="empty">Nothing recorded yet. Console actions and sign-ins will appear here.</div>';return}
  var rows=d.entries.map(function(e){
    var detail=Object.keys(e.detail||{}).map(function(k){return k+': '+e.detail[k]}).join(', ');
    return '<tr><td>'+fmtDate(e.createdAt)+'</td><td>'+esc(e.action)+'</td>'
      +'<td class="hide">'+esc(e.actorType)+'</td><td class="hide">'+esc(detail)+'</td></tr>';
  }).join('');
  $('auditBody').innerHTML='<table><thead><tr><th>When</th><th>Action</th><th class="hide">By</th><th class="hide">Detail</th></tr></thead><tbody>'+rows+'</tbody></table>';
}
async function tailorNudge(id,nudge){
  try{
    await api('/admin/api/console/tailors/'+id+'/update-nudge',{method:'POST',body:{nudge:nudge}});
    loaded.tailors=false;await loadTailors();
    msg(nudge?'This tailor will be prompted to update the app.':'Update prompt removed for this tailor.');
  }catch(e){msg(e.message,true)}
}
var editingAnnId=null;
function annWhen(iso){return iso?fmtDate(iso):'—'}
async function loadAnnouncements(){
  var d=await api('/admin/api/console/announcements');
  loaded.announcements=true;
  if(!d.announcements.length){
    $('annList').innerHTML='<div class="empty">No announcements yet. Create the first one above.</div>';return;
  }
  var rows=d.announcements.map(function(a){
    return '<tr><td><b>'+esc(a.title)+'</b><br>'+esc(a.message)+'</td>'
      +'<td>'+esc(a.target)+'</td>'
      +'<td class="hide">'+annWhen(a.startsAt)+' → '+annWhen(a.endsAt)+'</td>'
      +'<td class="hide">max '+a.frequencyCap+'×</td>'
      +'<td><span class="badge '+(a.active?'active':'suspended')+'">'+(a.active?'active':'off')+'</span></td>'
      +'<td><button class="small secondary" onclick="editAnnouncement(\\''+a.id+'\\')">Edit</button>'
      +'<button class="small secondary" onclick="toggleAnnouncement(\\''+a.id+'\\','+(a.active?'false':'true')+')">'+(a.active?'Turn off':'Turn on')+'</button>'
      +'<button class="small secondary" onclick="deleteAnnouncement(\\''+a.id+'\\')">Delete</button></td></tr>';
  }).join('');
  $('annList').innerHTML='<table><thead><tr><th>Announcement</th><th>Show to</th><th class="hide">Window</th><th class="hide">Frequency</th><th>Status</th><th>Actions</th></tr></thead><tbody>'+rows+'</tbody></table>';
  window._announcements=d.announcements;
}
function resetAnnForm(){
  editingAnnId=null;$('annFormTitle').textContent='New announcement';
  $('annTitle').value='';$('annMessage').value='';$('annTarget').value='all';
  $('annStarts').value='';$('annEnds').value='';$('annCap').value='1';
  $('annActive').checked=true;$('annCancel').style.display='none';
}
function editAnnouncement(id){
  var a=(window._announcements||[]).find(function(x){return x.id===id});
  if(!a)return;
  editingAnnId=id;$('annFormTitle').textContent='Edit announcement';
  $('annTitle').value=a.title;$('annMessage').value=a.message;
  $('annTarget').value=a.target;
  $('annStarts').value=a.startsAt?a.startsAt.slice(0,16):'';
  $('annEnds').value=a.endsAt?a.endsAt.slice(0,16):'';
  $('annCap').value=a.frequencyCap;$('annActive').checked=a.active;
  $('annCancel').style.display='inline-block';
  window.scrollTo({top:0,behavior:'smooth'});
}
async function saveAnnouncement(){
  var body={title:$('annTitle').value.trim(),message:$('annMessage').value.trim(),
    target:$('annTarget').value,
    startsAt:$('annStarts').value?new Date($('annStarts').value).toISOString():null,
    endsAt:$('annEnds').value?new Date($('annEnds').value).toISOString():null,
    frequencyCap:parseInt($('annCap').value,10)||1,
    active:$('annActive').checked};
  try{
    if(editingAnnId)await api('/admin/api/console/announcements/'+editingAnnId,{method:'PATCH',body:body});
    else await api('/admin/api/console/announcements',{method:'POST',body:body});
    resetAnnForm();loaded.announcements=false;await loadAnnouncements();
    msg('Announcement saved.');
  }catch(e){msg(e.message,true)}
}
async function toggleAnnouncement(id,active){
  try{
    await api('/admin/api/console/announcements/'+id,{method:'PATCH',body:{active:active}});
    loaded.announcements=false;await loadAnnouncements();
  }catch(e){msg(e.message,true)}
}
async function deleteAnnouncement(id){
  if(!confirm('Delete this announcement? Tailors will stop seeing it.'))return;
  try{
    await api('/admin/api/console/announcements/'+id,{method:'DELETE'});
    loaded.announcements=false;await loadAnnouncements();msg('Announcement deleted.');
  }catch(e){msg(e.message,true)}
}
async function loadAppUpdate(){
  var d=await api('/admin/api/console/app-update');
  loaded.appupdate=true;
  var u=d.appUpdate;
  $('updLatest').value=u.latestVersion||'';$('updMin').value=u.minSupportedVersion||'';
  $('updMessage').value=u.message||'';$('updUrgency').value=u.urgency||'optional';
  $('updStore').value=u.storeUrl||'';
  $('updNote').textContent=(u.updatedAt?'Last saved '+fmtDate(u.updatedAt)+'. ':'Not set yet — tailors see no update prompt. ')
    +d.nudgedTailors+' tailor(s) currently flagged with a personal update prompt (set per tailor in the Tailors section).';
}
async function saveAppUpdate(){
  var body={latestVersion:$('updLatest').value.trim()||null,
    minSupportedVersion:$('updMin').value.trim()||null,
    message:$('updMessage').value.trim()||null,
    urgency:$('updUrgency').value,
    storeUrl:$('updStore').value.trim()||null};
  try{
    await api('/admin/api/console/app-update',{method:'PUT',body:body});
    loaded.appupdate=false;await loadAppUpdate();
    msg('App update settings saved. The app picks them up on next launch.');
  }catch(e){msg(e.message,true)}
}
async function loadUsage(){
  var d=await api('/admin/api/console/usage');
  loaded.usage=true;
  var t=d.today;
  $('usageStats').innerHTML=
    stat(t.samples,'Samples today (cap '+d.caps.globalCap+', '+d.caps.perTailorCap+' per tailor)')
    +stat(t.generations,'Generations')
    +stat(t.refinements,'Prompt refinements')
    +stat(t.cacheHits,'Refiner cache hits')
    +stat(t.fallbacks,'Refiner fallbacks')
    +stat(d.gallery?d.gallery.total:null,'Gallery designs (approved '+(d.gallery?d.gallery.approved:'—')+')');
  var rows=d.last7Days.map(function(day){
    return '<tr><td>'+esc(day.date)+'</td><td>'+esc(num(day.samples))+'</td><td>'+esc(num(day.generations))+'</td><td>'+esc(num(day.refinements))+'</td><td>'+esc(num(day.cacheHits))+'</td><td>'+esc(num(day.fallbacks))+'</td></tr>';
  }).join('');
  $('usageTable').innerHTML='<table><thead><tr><th>Day (UTC)</th><th>Samples</th><th>Generations</th><th>Refinements</th><th>Cache hits</th><th>Fallbacks</th></tr></thead><tbody>'+rows+'</tbody></table>';
  $('limitsBody').innerHTML='<table><thead><tr><th>Limit</th><th>Free-tier cap</th><th>Used today</th><th class="hide">What happens at the cap</th></tr></thead><tbody>'
    +(d.limits||[]).map(function(l){
      return '<tr><td>'+esc(l.name)+'</td><td>'+esc(l.limit)+'</td><td>'+(l.used==null?'not measured here':esc(l.used))+'</td><td class="hide">'+esc(l.note)+'</td></tr>';
    }).join('')+'</tbody></table>';
  var labels={cloudDbBound:'Cloud database bound',galleryDbBound:'Gallery database bound',kvBound:'KV counters bound',aiBound:'Workers AI bound',authSecretSet:'AUTH_SECRET set (accounts can sign in)',googleSignInSet:'Google sign-in configured',emailSendingSet:'Email sending configured (Resend)',adminTokenSet:'ADMIN_TOKEN set'};
  $('healthBody').innerHTML=Object.keys(labels).map(function(k){
    return '<div><span class="dot'+(d.health[k]?' on':'')+'"></span>'+esc(labels[k])+'</div>';
  }).join('');
}
try{
  var saved=localStorage.getItem(LS_KEY)||'';
  if(saved){$('token').value=saved;loginAndLoad()}
}catch(e){}
</script></main></body></html>`;
