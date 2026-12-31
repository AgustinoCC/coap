// Primero la red (para recibir cambios); sin conexión usa la copia guardada.
const CACHE="mi-cocina-v1",ARCHIVOS=["./","index.html","local.js","manifest.webmanifest","icono-192.png","icono-512.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ARCHIVOS)));self.skipWaiting()});
self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()));
self.addEventListener("fetch",e=>{
  const r=e.request;
  if(r.method!=="GET"||new URL(r.url).origin!==location.origin)return; // las llamadas a la IA no se guardan
  e.respondWith(fetch(r).then(res=>{
    if(res.ok){const copia=res.clone();caches.open(CACHE).then(c=>c.put(r,copia))}
    return res;
  }).catch(()=>caches.match(r)));
});
