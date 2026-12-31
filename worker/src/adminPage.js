// Private admin page for the reference gallery. Served by the Worker at
// /admin; all data calls require the ADMIN_TOKEN secret. The token can be
// remembered in localStorage on this device only (opt-out checkbox +
// Forget button). Design images are fetched with the Authorization header
// and shown via blob object URLs — a plain <img src> cannot send the
// header and would 401.
export const ADMIN_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tailor Studio — Reference Gallery Admin</title>
<style>
:root{--bg:#14101f;--card:#1f1933;--text:#f3efff;--muted:#b9aede;--accent:#c9a227;--line:#352b57;--ok:#3fae6a;--warn:#d98a2b;--bad:#c75050}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--text)}
main{max-width:1100px;margin:0 auto;padding:16px}h1{font-size:20px;margin:4px 0}h2{font-size:16px;margin:0 0 8px}
.sub{color:var(--muted);font-size:13px;margin:0 0 12px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:12px 0}
label{display:block;font-size:13px;color:var(--muted);margin:10px 0 4px}
input,select,textarea{width:100%;padding:10px;border-radius:8px;border:1px solid var(--line);background:#17122a;color:var(--text);font-size:15px}
button{background:var(--accent);color:#17122a;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer;margin:6px 6px 0 0;font-size:14px}
button.secondary{background:transparent;color:var(--text);border:1px solid var(--line)}
button:disabled{opacity:.5}
.tabs{display:flex;gap:8px;margin:12px 0}
.tabs button{flex:1;margin:0;padding:12px}
.tabs button.off{background:transparent;color:var(--text);border:1px solid var(--line)}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{border:1px solid var(--line);border-radius:999px;padding:5px 10px;font-size:12px;cursor:pointer;background:transparent;color:var(--muted);margin:0}
.chip.on{background:var(--accent);color:#17122a;border-color:var(--accent);font-weight:700}
.filters{display:grid;grid-template-columns:1fr;gap:8px;margin:10px 0}
@media(min-width:640px){.filters{grid-template-columns:2fr 1fr 1fr}}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
@media(max-width:420px){.grid{grid-template-columns:repeat(2,1fr)}}
.design{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden;font-size:12px;color:var(--muted)}
.design .ph{width:100%;height:190px;background:#0d0a18;display:flex;align-items:center;justify-content:center;color:var(--muted);font-size:12px;text-align:center;padding:8px}
.design img{width:100%;height:190px;object-fit:cover;display:block;background:#000}
.design .body{padding:10px}.design b{color:var(--text);font-size:13px;display:block;margin-bottom:4px}
.badge{display:inline-block;border-radius:999px;padding:2px 8px;font-size:11px;font-weight:700;color:#17122a;background:var(--warn)}
.badge.approved{background:var(--ok)}.badge.retired{background:var(--bad);color:#fff}
.tag{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:1px 7px;margin:2px 2px 0 0;font-size:11px}
.design button{padding:7px 12px;font-size:13px}
#msg{white-space:pre-wrap;font-size:14px;color:var(--accent);margin-top:8px}
#msg.err{color:#ff9a9a}
.remember{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted);margin-top:10px}
.remember input{width:auto}
#uploadPreview{max-width:220px;border-radius:10px;margin-top:8px;display:none}
.empty{color:var(--muted);padding:24px;text-align:center}
</style></head><body><main>
<h1>Tailor Studio — Reference Gallery</h1>
<p class="sub">Private admin. Designs posted here feed the Studio AI as Nigerian style references. Rights status is required before approval.</p>

<div class="card" id="tokenCard"><h2>Admin login</h2>
<label>Admin token</label>
<input id="token" type="password" autocomplete="current-password" placeholder="ADMIN_TOKEN value">
<label class="remember"><input id="remember" type="checkbox" checked> Remember on this device (stored only in this browser)</label>
<button id="loadBtn" onclick="loginAndLoad()">Load designs</button>
<button class="secondary" id="forgetBtn" onclick="forgetToken()">Forget token</button>
<div id="msg"></div></div>

<div class="tabs">
<button id="tabDesigns" onclick="showTab('designs')">Designs</button>
<button id="tabUpload" class="off" onclick="showTab('upload')">+ Post a design</button>
</div>

<section id="designsSection">
<div class="filters">
<input id="search" type="search" placeholder="Search title, tags, photographer…" oninput="renderDesigns()">
<select id="statusFilter" onchange="renderDesigns()"><option value="">All statuses</option><option value="approved">Approved</option><option value="draft">Drafts</option><option value="retired">Retired</option></select>
<select id="styleFilter" onchange="renderDesigns()"><option value="">All styles</option></select>
</div>
<div id="count" class="sub"></div>
<div class="grid" id="grid"></div>
<div class="empty" id="empty" style="display:none"></div>
</section>

<section id="uploadSection" style="display:none">
<div class="card"><h2>Post a design</h2>
<label>Image</label><input id="file" type="file" accept="image/*" onchange="previewUpload()">
<img id="uploadPreview" alt="Upload preview">
<label>Title</label><input id="title">
<label>Style tags</label><div class="chips" id="styleChips"></div>
<label>Fabric tags</label><div class="chips" id="fabricChips"></div>
<label>Occasion</label><input id="occasion" placeholder="wedding / owambe / everyday">
<label>Gender</label><select id="gender"><option value="">—</option><option>men</option><option>women</option><option>unisex</option></select>
<label>Colour family</label><input id="colour">
<label>Construction notes</label><textarea id="notes" rows="3"></textarea>
<label>Source type</label><select id="sourceType"><option>own-generated</option><option>licensed-stock</option><option>tailor-submitted</option></select>
<label>Rights status (required to approve)</label><input id="rights" placeholder="e.g. Pexels licence / own generated / consent on file">
<label>Source URL</label><input id="sourceUrl">
<label>Photographer</label><input id="photographer">
<label>Consent reference</label><input id="consent">
<label>Quality (1–5)</label><input id="quality" type="number" min="1" max="5" value="3">
<button id="uploadBtn" onclick="upload()">Upload as draft</button>
<p class="sub">After upload it appears under Designs as a draft — tap Approve on its card to feed it to the AI.</p>
</div></section>
</main>
<script>
var $=function(id){return document.getElementById(id)};
var LS_KEY='tailorStudioAdminToken';
var designs=[];var objectUrls=[];var taxonomy={style:[],fabric:[]};
var selected={style:new Set(),fabric:new Set()};
function token(){return $('token').value.trim()}
function msg(t,isErr){var m=$('msg');m.textContent=t;m.className=isErr?'err':''}
function showTab(which){
  $('designsSection').style.display=which==='designs'?'':'none';
  $('uploadSection').style.display=which==='upload'?'':'none';
  $('tabDesigns').className=which==='designs'?'':'off';
  $('tabUpload').className=which==='upload'?'':'off';
}
function forgetToken(){
  localStorage.removeItem(LS_KEY);sessionStorage.removeItem('adminToken');
  $('token').value='';designs=[];renderDesigns();
  msg('Token forgotten on this device. Enter it again to load designs.');
}
async function api(path,opts){
  opts=opts||{};
  var headers={'Content-Type':'application/json','Authorization':'Bearer '+token()};
  if(opts.headers)for(var k in opts.headers)headers[k]=opts.headers[k];
  var r=await fetch(path,{method:opts.method||'GET',headers:headers,body:opts.body});
  var data=await r.json().catch(function(){return{}});
  if(!r.ok){var e=new Error(data.message||('HTTP '+r.status));e.status=r.status;throw e}
  return data;
}
function friendlyError(e){
  if(e.status===401)return 'Wrong admin token. Check the ADMIN_TOKEN value you set in Cloudflare and try again.';
  if(e.status===503)return 'Admin is not set up yet: set the ADMIN_TOKEN secret in Cloudflare, then reload this page.';
  return e.message||'Something went wrong. Check your connection and try again.';
}
function chips(el,items,set){
  el.innerHTML='';
  items.forEach(function(t){
    var b=document.createElement('button');b.type='button';b.className='chip';b.textContent=t;
    b.onclick=function(){if(set.has(t)){set.delete(t)}else{set.add(t)}b.classList.toggle('on')};
    el.appendChild(b);
  });
}
async function loadTaxonomy(){
  taxonomy=await api('/admin/api/taxonomy');
  var sc=$('styleChips');sc.innerHTML='';
  [['Nigerian native',taxonomy.native],['Modern / Western designer',taxonomy.modern],['Shared',taxonomy.shared]].forEach(function(g){
    if(!g[1]||!g[1].length)return;
    var h=document.createElement('div');h.className='sub';h.style.cssText='width:100%;font-weight:700;margin-top:6px';h.textContent=g[0];sc.appendChild(h);
    var wrap=document.createElement('div');wrap.className='chips';sc.appendChild(wrap);
    chips(wrap,g[1],selected.style);
  });
  if(!taxonomy.native)chips(sc,taxonomy.style,selected.style);
  chips($('fabricChips'),taxonomy.fabric,selected.fabric);
  var sel=$('styleFilter');var current=sel.value;
  sel.innerHTML='<option value="">All styles</option>';
  taxonomy.style.forEach(function(t){var o=document.createElement('option');o.value=t;o.textContent=t;sel.appendChild(o)});
  sel.value=current;
}
async function loginAndLoad(){
  if(!token()){msg('Enter your admin token first.',true);return}
  $('loadBtn').disabled=true;msg('Loading designs…');
  try{
    await loadTaxonomy();
    var d=await api('/admin/api/designs');
    designs=d.designs||[];
    if($('remember').checked){localStorage.setItem(LS_KEY,token())}
    else{localStorage.removeItem(LS_KEY)}
    renderDesigns();
    msg(designs.length+' design(s) loaded.'+($('remember').checked?' Token remembered on this device — next visit loads automatically.':''));
    showTab('designs');
  }catch(e){
    if(e.status===401){localStorage.removeItem(LS_KEY)}
    msg(friendlyError(e),true);
  }finally{$('loadBtn').disabled=false}
}
function filtered(){
  var q=$('search').value.trim().toLowerCase();
  var status=$('statusFilter').value;var style=$('styleFilter').value;
  return designs.filter(function(x){
    if(status&&x.status!==status)return false;
    if(style&&(x.styleTags||[]).indexOf(style)<0)return false;
    if(!q)return true;
    var hay=[x.title,x.id,x.occasion,x.photographer,x.source_type,(x.styleTags||[]).join(' '),(x.fabricTags||[]).join(' ')].join(' ').toLowerCase();
    return hay.indexOf(q)>=0;
  });
}
function revokeUrls(){objectUrls.forEach(function(u){URL.revokeObjectURL(u)});objectUrls=[]}
async function loadImage(img,ph,id){
  try{
    var r=await fetch('/admin/api/designs/'+encodeURIComponent(id)+'/image',{headers:{'Authorization':'Bearer '+token()}});
    if(!r.ok)throw new Error('HTTP '+r.status);
    var blob=await r.blob();var url=URL.createObjectURL(blob);objectUrls.push(url);
    img.src=url;img.style.display='block';ph.style.display='none';
  }catch(e){ph.textContent='Image could not load ('+e.message+'). Tap Load designs to retry.'}
}
var imgObserver=('IntersectionObserver' in window)?new IntersectionObserver(function(entries){
  entries.forEach(function(en){
    if(en.isIntersecting){imgObserver.unobserve(en.target);loadImage(en.target._img,en.target._ph,en.target._id)}
  });
},{rootMargin:'300px'}):null;
function renderDesigns(){
  revokeUrls();
  var list=filtered();var grid=$('grid');grid.innerHTML='';
  $('count').textContent=designs.length?('Showing '+list.length+' of '+designs.length+' design(s)'):'';
  $('empty').style.display=list.length?'none':'block';
  $('empty').textContent=designs.length?'No designs match this search/filter.':'No designs loaded yet — enter your token above and tap Load designs.';
  list.forEach(function(x){
    var div=document.createElement('div');div.className='design';
    var ph=document.createElement('div');ph.className='ph';ph.textContent='Loading image…';
    var img=document.createElement('img');img.alt=x.title||x.id;img.style.display='none';
    div.appendChild(ph);div.appendChild(img);
    var body=document.createElement('div');body.className='body';
    var b=document.createElement('b');b.textContent=x.title||x.id;body.appendChild(b);
    var badge=document.createElement('span');badge.className='badge '+x.status;badge.textContent=x.status;body.appendChild(badge);
    var meta=document.createElement('div');
    meta.textContent='Quality '+(x.quality_rating||'—')+' · used '+(x.usage_count||0)+' · approved '+(x.approved_count||0)+' · rejected '+(x.rejected_count||0);
    body.appendChild(meta);
    var tags=document.createElement('div');
    (x.styleTags||[]).concat(x.fabricTags||[]).forEach(function(t){
      var s=document.createElement('span');s.className='tag';s.textContent=t;tags.appendChild(s);
    });
    if(x.occasion){var s2=document.createElement('span');s2.className='tag';s2.textContent=x.occasion;tags.appendChild(s2)}
    body.appendChild(tags);
    var src=document.createElement('div');
    src.textContent=(x.source_type||'')+(x.photographer?' · '+x.photographer:'')+(x.rights_status?' · '+x.rights_status:'');
    body.appendChild(src);
    if(x.status!=='approved'){
      var ab=document.createElement('button');ab.textContent='Approve';
      ab.onclick=function(){act(x.id,'approve')};body.appendChild(ab);
    }
    if(x.status!=='retired'){
      var rb=document.createElement('button');rb.className='secondary';rb.textContent='Retire';
      rb.onclick=function(){if(confirm('Retire this design? Its images are deleted.'))act(x.id,'retire')};
      body.appendChild(rb);
    }
    div.appendChild(body);grid.appendChild(div);
    if(imgObserver){div._img=img;div._ph=ph;div._id=x.id;imgObserver.observe(div)}
    else{loadImage(img,ph,x.id)}
  });
}
async function act(id,action){
  try{
    await api('/admin/api/designs/'+encodeURIComponent(id)+'/'+action,{method:'POST'});
    msg(action==='approve'?'Approved — this design now feeds the AI.':'Retired and images deleted.');
    var d=await api('/admin/api/designs');designs=d.designs||[];renderDesigns();
  }catch(e){msg(friendlyError(e),true)}
}
function fileToDataUrl(file){return new Promise(function(res,rej){var r=new FileReader();r.onload=function(){res(r.result)};r.onerror=rej;r.readAsDataURL(file)})}
function previewUpload(){
  var file=$('file').files[0];var img=$('uploadPreview');
  if(!file){img.style.display='none';return}
  fileToDataUrl(file).then(function(url){img.src=url;img.style.display='block'}).catch(function(){});
}
async function derivative(file){
  var url=await fileToDataUrl(file);var img=new Image();
  await new Promise(function(res,rej){img.onload=res;img.onerror=rej;img.src=url});
  var scale=Math.min(1,500/Math.max(img.width,img.height));
  var c=document.createElement('canvas');
  c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);
  return c.toDataURL('image/jpeg',0.85);
}
async function upload(){
  try{
    var file=$('file').files[0];if(!file){msg('Choose an image first.',true);return}
    if(!token()){msg('Enter your admin token and load designs first.',true);return}
    $('uploadBtn').disabled=true;msg('Uploading…');
    var original=await fileToDataUrl(file);var reference=await derivative(file);
    var body={title:$('title').value,styleTags:Array.from(selected.style),fabricTags:Array.from(selected.fabric),
      occasion:$('occasion').value,gender:$('gender').value,colourFamily:$('colour').value,
      constructionNotes:$('notes').value,sourceType:$('sourceType').value,rightsStatus:$('rights').value,
      sourceUrl:$('sourceUrl').value,photographer:$('photographer').value,consentRef:$('consent').value,
      qualityRating:Number($('quality').value),originalBase64:original,referenceBase64:reference,mimeType:'image/jpeg'};
    var d=await api('/admin/api/designs',{method:'POST',body:JSON.stringify(body)});
    msg('Draft uploaded. Find it under Designs and tap Approve to feed the AI.');
    var list=await api('/admin/api/designs');designs=list.designs||[];
    $('statusFilter').value='draft';renderDesigns();showTab('designs');
  }catch(e){msg(friendlyError(e),true)}
  finally{$('uploadBtn').disabled=false}
}
(function init(){
  var saved='';
  try{saved=localStorage.getItem(LS_KEY)||''}catch(e){}
  if(saved){$('token').value=saved;$('remember').checked=true;loginAndLoad()}
  else{renderDesigns()}
})();
</script></body></html>`;
