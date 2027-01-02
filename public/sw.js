// Recebe os lembretes com o painel fechado. Não guarda nada do painel.
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{let m={};try{m=e.data.json()}catch{}e.waitUntil(self.registration.showNotification(m.titulo||'Meu painel',{body:m.corpo||'',tag:m.tag||'painel',icon:'/icone-192.png',badge:'/icone-192.png',lang:'pt-BR',data:{url:m.url||'/'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const u=String(e.notification.data?.url||'/'),ir=/^\/#[a-z]+$/.test(u)?u:'/';e.waitUntil((async()=>{const w=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of w)if(new URL(c.url).origin===self.location.origin){await c.focus().catch(()=>{});c.postMessage({ir:ir.slice(1)});return}await self.clients.openWindow(ir)})())});
