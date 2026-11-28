// js/api.js: Pemanggil API server dan pemuatan thread
const api=async(p,o={})=>{const r=await fetch(p,{method:o.method||"GET",headers:{"Content-Type":"application/json"},body:o.body?JSON.stringify(o.body):undefined,credentials:"same-origin"});const d=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(d.error||"Terjadi kesalahan. Coba lagi."),{status:r.status});return d};
async function loadThreads(){if(!ME){T=[];voted=new Set();return}const d=await api("/api/threads");T=d.threads;voted=new Set(d.voted)}
