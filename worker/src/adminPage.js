// Private admin page for the reference gallery. Served by the Worker at
// /admin; all data calls require the ADMIN_TOKEN secret (entered here,
// kept in sessionStorage only). No public access to designs.
export const ADMIN_HTML = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tailor Studio — Reference Gallery Admin</title>
<style>
:root{--bg:#14101f;--card:#1f1933;--text:#f3efff;--muted:#b9aede;--accent:#c9a227;--line:#352b57}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--text)}
main{max-width:960px;margin:0 auto;padding:16px}h1{font-size:20px}h2{font-size:16px;margin-top:28px}
.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:12px 0}
label{display:block;font-size:13px;color:var(--muted);margin:10px 0 4px}
input,select,textarea{width:100%;padding:10px;border-radius:8px;border:1px solid var(--line);background:#17122a;color:var(--text)}
button{background:var(--accent);color:#17122a;border:0;border-radius:8px;padding:10px 16px;font-weight:600;cursor:pointer;margin:6px 6px 0 0}
button.secondary{background:transparent;color:var(--text);border:1px solid var(--line)}
.chips{display:flex;flex-wrap:wrap;gap:6px}.chip{border:1px solid var(--line);border-radius:999px;padding:5px 10px;font-size:12px;cursor:pointer;background:transparent;color:var(--muted)}
.chip.on{background:var(--accent);color:#17122a;border-color:var(--accent)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
.design img{width:100%;height:180px;object-fit:cover;border-radius:8px;background:#000}
.design{font-size:12px;color:var(--muted)}.design b{color:var(--text)}
#msg{white-space:pre-wrap;font-size:13px;color:var(--accent)}
</style></head><body><main>
<h1>Tailor Studio — Reference Gallery</h1>
<p style="color:var(--muted);font-size:13px">Private admin. Designs posted here feed the Studio AI as style references. Rights status is required before approval.</p>
<div class="card"><label>Admin token</label>
<input id="token" type="password" autocomplete="off" placeholder="ADMIN_TOKEN value">
<button onclick="saveToken()">Save token</button><button class="secondary" onclick="loadDesigns()">Load designs</button>
<div id="msg"></div></div>

<div class="card"><h2>Post a design</h2>
<label>Image</label><input id="file" type="file" accept="image/*">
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
<button onclick="upload()">Upload as draft</button></div>

<h2>Designs</h2>
<div><button class="secondary" onclick="loadDesigns('draft')">Drafts</button>
<button class="secondary" onclick="loadDesigns('approved')">Approved</button>
<button class="secondary" onclick="loadDesigns('')">All</button></div>
<div class="grid" id="grid"></div>
</main>
<script>
const $=id=>document.getElementById(id);
const token=()=>sessionStorage.getItem('adminToken')||'';
$('token').value=token();
function msg(t){$('msg').textContent=t}
function saveToken(){sessionStorage.setItem('adminToken',$('token').value.trim());msg('Token saved for this session.')}
async function api(path,opts={}){const r=await fetch(path,{...opts,headers:{'Content-Type':'application/json','Authorization':'Bearer '+token(),...(opts.headers||{})}});
 const data=await r.json().catch(()=>({}));if(!r.ok)throw new Error(data.message||('HTTP '+r.status));return data}
let taxonomy={style:[],fabric:[]};const selected={style:new Set(),fabric:new Set()};
function chips(el,items,set){el.innerHTML='';items.forEach(t=>{const b=document.createElement('button');b.type='button';b.className='chip';b.textContent=t;
 b.onclick=()=>{set.has(t)?set.delete(t):set.add(t);b.classList.toggle('on')};el.appendChild(b)})}
async function loadTaxonomy(){try{taxonomy=await api('/admin/api/taxonomy');chips($('styleChips'),taxonomy.style,selected.style);chips($('fabricChips'),taxonomy.fabric,selected.fabric)}catch(e){msg(e.message)}}
function fileToDataUrl(file){return new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file)})}
async function derivative(file){const url=await fileToDataUrl(file);const img=new Image();await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=url});
 const scale=Math.min(1,500/Math.max(img.width,img.height));const c=document.createElement('canvas');
 c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
 c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c.toDataURL('image/jpeg',0.85)}
async function upload(){try{const file=$('file').files[0];if(!file)return msg('Choose an image first.');
 const [original,reference]=[await fileToDataUrl(file),await derivative(file)];
 const body={title:$('title').value,styleTags:[...selected.style],fabricTags:[...selected.fabric],
 occasion:$('occasion').value,gender:$('gender').value,colourFamily:$('colour').value,
 constructionNotes:$('notes').value,sourceType:$('sourceType').value,rightsStatus:$('rights').value,
 sourceUrl:$('sourceUrl').value,photographer:$('photographer').value,consentRef:$('consent').value,
 qualityRating:Number($('quality').value),originalBase64:original,referenceBase64:reference,mimeType:'image/jpeg'};
 const d=await api('/admin/api/designs',{method:'POST',body:JSON.stringify(body)});
 msg('Draft created: '+d.id+' — approve it below to feed the AI.');loadDesigns('draft')}catch(e){msg(e.message)}}
async function act(id,action){try{await api('/admin/api/designs/'+id+'/'+action,{method:'POST'});msg(action+' ok: '+id);loadDesigns()}catch(e){msg(e.message)}}
async function loadDesigns(status=''){try{const d=await api('/admin/api/designs'+(status?'?status='+status:''));
 $('grid').innerHTML='';for(const x of d.designs){const div=document.createElement('div');div.className='card design';
  div.innerHTML='<img alt=""><br><b></b><br><span></span><br>';
  div.querySelector('b').textContent=x.title||x.id;
  div.querySelector('span').textContent=x.status+' · '+(x.styleTags||[]).join(', ')+' · used '+x.usage_count+' · ok '+x.approved_count+'/'+(x.approved_count+x.rejected_count);
  const img=div.querySelector('img');
  fetch('/admin/api/designs/'+x.id+'/image',{headers:{'Authorization':'Bearer '+token()}})
   .then(r=>r.ok?r.blob():null).then(b=>{if(b)img.src=URL.createObjectURL(b)}).catch(()=>{});
  if(x.status!=='approved'){const b=document.createElement('button');b.textContent='Approve';b.onclick=()=>act(x.id,'approve');div.appendChild(b)}
  if(x.status!=='retired'){const b=document.createElement('button');b.className='secondary';b.textContent='Retire';b.onclick=()=>act(x.id,'retire');div.appendChild(b)}
  $('grid').appendChild(div)}
 msg(d.designs.length+' design(s)')}catch(e){msg(e.message)}}
loadTaxonomy();
</script></body></html>`;
