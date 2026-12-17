// Service worker dasar Muse Chat: cache shell + tampilkan notifikasi.
const CACHE="muse-chat-v1";
self.addEventListener("install",(e)=>{self.skipWaiting();e.waitUntil(caches.open(CACHE).then(c=>c.addAll(["/","/manifest.webmanifest","/icon-192.png"])).catch(()=>{}));});
self.addEventListener("activate",(e)=>{e.waitUntil(self.clients.claim());});
self.addEventListener("fetch",(e)=>{if(e.request.method!=="GET")return;e.respondWith(fetch(e.request).catch(()=>caches.match(e.request)));});
self.addEventListener("notificationclick",(e)=>{e.notification.close();e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(cs=>{for(const c of cs){if("focus" in c)return c.focus();}return self.clients.openWindow("/");}));});
