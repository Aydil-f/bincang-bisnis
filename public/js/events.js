// js/events.js: Event klik, pencarian, dialog, thread baru
document.addEventListener("click",e=>{const c=e.target.closest("[data-c]"),s=e.target.closest("[data-s]"),v=e.target.closest("[data-v]"),n=e.target.closest("[data-new]");
if(c)pickCat(c.dataset.c);
if(s){sort=s.dataset.s;document.querySelectorAll("[data-s]").forEach(b=>b.setAttribute("aria-pressed",b===s));list()}
if(v&&requireAuth("memberi dukungan")){const t=T.find(x=>x.id==v.dataset.v);if(t.busy)return;t.busy=1;const was=voted.has(t.id);was?(voted.delete(t.id),t.v--):(voted.add(t.id),t.v++);list();api("/api/threads/"+t.id+"/vote",{method:"POST"}).then(d=>{t.v=d.votes;d.voted?voted.add(t.id):voted.delete(t.id)}).catch(x=>{was?(voted.add(t.id),t.v++):(voted.delete(t.id),t.v--);toast(x.message)}).finally(()=>{t.busy=0;list()})}
if(n&&requireAuth("membuat thread"))$("#dlg").showModal()});
$("#q").oninput=e=>{query=e.target.value.toLowerCase();list()};
$("#cancel").onclick=()=>$("#dlg").close();
$("#pv").onclick=()=>$("#fleet").scrollBy({left:-280,behavior:"smooth"});$("#nx").onclick=()=>$("#fleet").scrollBy({left:280,behavior:"smooth"});
$("#post").onclick=()=>busy($("#post"),"Menerbitkan...",async()=>{const t=$("#nt").value.trim(),b=$("#nb").value.trim();if(!t||!b)return toast("Judul dan isi wajib diisi");
try{const d=await api("/api/threads",{method:"POST",body:{cat:$("#nc").value,t,body:b}});T.push(d.thread);$("#nt").value=$("#nb").value="";$("#dlg").close();toast("Thread diterbitkan");init();location.hash="t"+d.thread.id}catch(x){toast(x.message)}});
document.addEventListener("click",e=>{const a=e.target.closest(".tabbar a");if(a&&a.hash===location.hash){const t=document.querySelector(a.hash);t?t.scrollIntoView():scrollTo({top:0,behavior:"smooth"})}});
document.addEventListener("pointerdown",e=>{const t=e.target.closest(".btn,.chip,.cc,.tc,.arr,.vote,.pill a,.pill button,.tabbar a,.tabbar button");if(!t)return;const r=t.getBoundingClientRect();t.style.setProperty("--x",(e.clientX-r.left)+"px");t.style.setProperty("--y",(e.clientY-r.top)+"px")},{passive:true});
document.addEventListener("click",async e=>{const d=e.target.closest("[data-del]");if(!d||!ME)return;const k=d.dataset.del[0],id=Number(d.dataset.del.slice(1));
const src=k==="t"?T.find(x=>x.id===id):(T.find(x=>x.r.some(r=>r.id===id))||{r:[]}).r.find(r=>r.id===id);let reason;
if(ME.mod&&src&&src.u!==ME.name){reason=prompt((k==="t"?"Thread ini akan dihapus beserta semua balasannya.":"Balasan ini akan dihapus.")+" Tulis alasan (dicatat di log moderasi):","Melanggar aturan forum");if(reason===null)return}
else if(!confirm(k==="t"?"Hapus thread ini beserta semua balasannya?":"Hapus balasan ini?"))return;
const dbody=reason===undefined?undefined:{reason};
if(k==="t"){const old=T;T=T.filter(x=>x.id!==id);init();location.hash="forum";try{await api("/api/threads/"+id,{method:"DELETE",body:dbody});toast("Thread dihapus")}catch(x){T=old;init();list();toast(x.message)}}
else{const t=T.find(x=>x.r.some(r=>r.id===id));if(!t)return;const old=t.r;t.r=old.filter(r=>r.id!==id);detail(t);paintAuth();try{await api("/api/replies/"+id,{method:"DELETE",body:dbody});toast("Balasan dihapus")}catch(x){t.r=old;detail(t);paintAuth();toast(x.message)}}});
