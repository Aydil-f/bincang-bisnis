// js/utils.js: Fungsi bantu: $, esc, toast, slug
const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ini=n=>n.split(" ").map(w=>w[0]).slice(0,2).join("").replace(/[^\p{L}\p{N}]/gu,"");
function toast(m){const t=$("#toast");t.textContent=m;t.classList.add("on");setTimeout(()=>t.classList.remove("on"),1800)}
const slug=n=>n.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
async function busy(b,txt,fn){const o=b.textContent;b.disabled=true;b.textContent=txt;try{return await fn()}finally{b.disabled=false;b.textContent=o}}
