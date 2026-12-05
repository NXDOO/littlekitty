const CACHE = 'little-sprout-v36';
const PACK_CACHE='sprout-stroke-packs-v1';
const FILES = ['./','./index.html','./style.css','./app.js','./azure.js','./speech.js','./speech-input.js','./voice-chat.js','./chat-history.js','./flashcards.js','./vocabulary.js','./kitten.js','./offline.js','./assets/kitten-idle.svg','./assets/kitten-wave.svg','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png','./apple-touch-icon-kitty.png','./vendor/hanzi-writer.min.js','./vendor/speech-sdk.js','./data/index.json','./data/offline.json',...['好','学','大','小','日','月','山','水','木','人'].map(c=>'./data/'+encodeURIComponent(c)+'.json')];
let catalog;
async function packedCharacter(character) {
  if(!await caches.has(PACK_CACHE))return null;
  if(!catalog) {
    const response=await caches.match(new URL('./data/index.json',self.registration.scope));
    if(!response)return null;
    catalog=await response.json();
  }
  const file=catalog.characters[character]?.pack;
  if(!file)return null;
  const response=await (await caches.open(PACK_CACHE)).match(new URL('./data/packs/'+file,self.registration.scope));
  if(!response)return null;
  const data=(await response.json()).characters[character];
  if(!data)throw new Error('Downloaded stroke pack is missing the requested character');
  return new Response(JSON.stringify(data),{headers:{'Content-Type':'application/json; charset=utf-8'}});
}
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('little-sprout-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET'||new URL(event.request.url).origin!==self.location.origin)return;
  const path=new URL(event.request.url).pathname;
  const dataRoot=new URL('./data/',self.registration.scope).pathname;
  if(path.startsWith(dataRoot+'packs/'))return;
  event.respondWith((async()=>{
    if(path.startsWith(dataRoot) && path.endsWith('.json')) {
      const character=decodeURIComponent(path.slice(dataRoot.length,-5));
      if([...character].length===1) {
        const packed=await packedCharacter(character);
        if(packed)return packed;
      }
    }
    return fetch(event.request).then(response=>{if(response.ok){const copy=response.clone();event.waitUntil(caches.open(CACHE).then(cache=>cache.put(event.request,copy)));}return response;}).catch(async()=>{
    const cached=await caches.match(event.request);
    if(cached)return cached;
    if(event.request.mode==='navigate'){
      const shell=await caches.match('./index.html');
      if(shell)return shell;
    }
    return new Response('This resource is not cached. Reconnect and try again.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});
    });
  })());
});
