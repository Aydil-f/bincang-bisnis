// js/main.js: Titik masuk aplikasi
async function boot(){try{ME=(await api("/api/me")).user}catch(e){}try{await loadThreads()}catch(e){}init();route();paintAuth()}
boot();

function markTab(){
  const h = location.hash || "#beranda";
  document.querySelectorAll(".tabbar a").forEach(a=>{
    const on = a.getAttribute("href") === h ||
               (a.hasAttribute("data-auth") && (h === "#profil" || h === "#masuk" || h === "#daftar"));
    a.classList.toggle("on", on);
  });
}
window.addEventListener("hashchange", markTab);
markTab();