// js/moderasi.js: Laporan, sematkan/kunci thread, blokir anggota, panel moderasi
function modHtml(d){
const reps=d.reports.map(r=>`<div class="post"><div class="meta"><span class="tag">${r.kind==="t"?"Thread":"Balasan"}</span>dilaporkan oleh ${esc(r.reporter)} – ${esc(r.time)}</div><p><b>Alasan:</b> ${esc(r.reason)}</p><div class="mquote"><div class="meta">Oleh ${esc(r.author)}${r.authorMod?" (moderator)":""}${r.banned?" – diblokir":""} di <a href="#t${r.tid}">${esc(r.title)}</a></div><p>${esc(r.body)}</p></div><div class="mrow"><button class="btn danger" data-mdel="${r.target}">Hapus konten</button><button class="btn" data-mok="${r.id}">Abaikan laporan</button>${r.authorMod?"":`<button class="btn" data-ban="${esc(r.author)}" data-banned="${r.banned?1:0}">${r.banned?"Buka blokir":"Blokir penulis"}</button>`}</div></div>`).join("")||'<div class="empty">Tidak ada laporan yang menunggu. Forum aman.</div>';
const ban=d.banned.map(n=>`<div class="post"><div class="who"><div class="av">${ini(n)}</div><div><b>${esc(n)}</b></div><div class="acts"><button class="del soft" data-ban="${esc(n)}" data-banned="1">Buka blokir</button></div></div></div>`).join("")||'<div class="empty">Tidak ada anggota yang diblokir.</div>';
const lg=d.log.map(l=>`<div class="mlog"><span>${esc(l.time)}</span> ${esc(l.mod)}: ${esc(l.detail)}</div>`).join("")||'<div class="empty">Belum ada tindakan moderasi.</div>';
return `<h3 class="mh">Laporan menunggu (${d.reports.length})</h3>${reps}<h3 class="mh">Anggota diblokir (${d.banned.length})</h3>${ban}<h3 class="mh">Catatan moderasi</h3><div class="post">${lg}</div>`}
async function modLoad(){const el=$("#mbody");if(!el)return;try{el.innerHTML=modHtml(await api("/api/mod"))}catch(x){el.innerHTML=`<div class="empty">${esc(x.message)}</div>`}}
function modView(){shell(`<h1>Panel moderasi</h1><div class="meta" style="margin-top:8px">Tinjau laporan, kelola anggota, dan lihat catatan tindakan.</div>`,`<div id="mbody"><div class="empty">Memuat...</div></div>`);modLoad()}
async function modSync(){await loadThreads();init();const m=location.hash.match(/^#t(\d+)$/),t=m&&T.find(x=>x.id==m[1]);if(t){detail(t);paintAuth()}else if(location.hash==="#moderasi")modLoad();else list()}
document.addEventListener("click",async e=>{
const b=e.target.closest("[data-rep],[data-pin],[data-lock],[data-ban],[data-mdel],[data-mok]");if(!b||!ME)return;
try{
if(b.dataset.rep){const k=b.dataset.rep[0],id=Number(b.dataset.rep.slice(1));
const why=prompt("Kenapa konten ini dilaporkan? (misalnya spam, kasar, atau tidak relevan)");if(why===null)return;
if(why.trim().length<3)return toast("Tulis alasan minimal 3 karakter");
const d=await api("/api/reports",{method:"POST",body:{kind:k,id,reason:why.trim()}});toast(d.dup?"Anda sudah melaporkan konten ini":"Laporan terkirim. Terima kasih.")}
else if(b.dataset.pin||b.dataset.lock){const key=b.dataset.pin?"pin":"lock",t=T.find(x=>x.id==b.dataset[key]);if(!t)return;
const d=await api("/api/threads/"+t.id+"/"+key,{method:"POST"});t[key]=d.on?1:0;detail(t);paintAuth();
toast(key==="pin"?(d.on?"Thread disematkan":"Sematan dilepas"):(d.on?"Thread dikunci":"Kunci dibuka"))}
else if(b.dataset.ban){const name=b.dataset.ban,was=b.dataset.banned==="1";
const why=prompt(was?"Alasan membuka blokir "+name+":":"Alasan memblokir "+name+" (dicatat di log moderasi):",was?"":"Melanggar aturan forum");if(why===null)return;
await api("/api/mod/ban",{method:"POST",body:{name,banned:!was,reason:why}});toast(was?"Blokir dibuka":"Anggota diblokir");await modSync()}
else if(b.dataset.mdel){const k=b.dataset.mdel[0],id=Number(b.dataset.mdel.slice(1));
const why=prompt("Hapus konten ini? Tulis alasan (dicatat di log moderasi):","Melanggar aturan forum");if(why===null)return;
await api((k==="t"?"/api/threads/":"/api/replies/")+id,{method:"DELETE",body:{reason:why}});toast("Konten dihapus");await modSync()}
else if(b.dataset.mok){await api("/api/mod/reports/"+b.dataset.mok+"/dismiss",{method:"POST"});toast("Laporan diabaikan");modLoad()}
}catch(x){toast(x.message)}});
