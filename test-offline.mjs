import {chromium,webkit} from 'playwright';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const manifest=JSON.parse(await readFile('dist/data/offline.json','utf8'));
const catalog=JSON.parse(await readFile('dist/data/index.json','utf8'));
const characters=new Set();
let total=0;
for(const pack of manifest.packs){
  const bytes=await readFile('dist/data/packs/'+pack.file);
  assert.equal(bytes.length,pack.bytes);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),pack.sha256);
  const data=JSON.parse(bytes).characters;
  assert.equal(Object.keys(data).length,pack.count);
  for(const [character,strokes] of Object.entries(data)){
    assert.equal(characters.has(character),false);
    characters.add(character);
    assert.equal(strokes.strokes.length,catalog.characters[character].strokes);
    assert.equal(catalog.characters[character].pack,pack.file);
  }
  total+=bytes.length;
}
assert.equal(characters.size,catalog.count);
assert.equal(characters.size,manifest.count);
assert.equal(total,manifest.bytes);
for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  try {
    const context=await browser.newContext({viewport:{width:1024,height:768}});
    await context.addInitScript(()=>{
      window.packRequests=[];window.downloadMode='ok';
      const fetch=window.fetch.bind(window);
      window.fetch=async(...args)=>{
        const url=String(args[0]);
        if(url.includes('/data/packs/')){
          window.packRequests.push(url);
          await new Promise(resolve=>setTimeout(resolve,80));
          if(window.downloadMode==='network')throw new TypeError('Fetch failed');
          if(window.downloadMode==='corrupt')return new Response('{}',{headers:{'Content-Type':'application/json'}});
        }
        return fetch(...args);
      };
      const put=Cache.prototype.put;
      Cache.prototype.put=function(request,response){
        if(String(request).includes('/data/packs/') && window.downloadMode==='quota')return Promise.reject(new DOMException('Storage full','QuotaExceededError'));
        return put.call(this,request,response);
      };
    });
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto('http://127.0.0.1:4173/#home');
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await page.locator('#parent-settings').click();
    await page.waitForFunction(()=>document.querySelector('#offline-summary').textContent.includes('9,574'));
    for(const [mode,hint] of [['corrupt','校验失败'],['network','无法下载']]){
      await page.evaluate(mode=>window.downloadMode=mode,mode);
      await page.locator('#download-offline').click();
      await page.waitForFunction(hint=>document.querySelector('#offline-status').textContent.includes(hint),hint);
      await page.waitForFunction(()=>!document.querySelector('#download-offline').disabled);
      assert.equal(await page.locator('#offline-progress').getAttribute('value'),'0');
    }
    await page.evaluate(()=>window.downloadMode='ok');
    await page.locator('#download-offline').click();
    await page.waitForFunction(()=>document.querySelector('#offline-progress').value>0);
    await page.locator('#cancel-offline').click();
    await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('下载已暂停'));
    const saved=await page.evaluate(async()=>(await (await caches.open('sprout-stroke-packs-v1')).keys()).map(key=>key.url));
    assert.ok(saved.length>0 && saved.length<manifest.packs.length);
    await page.evaluate(()=>window.downloadMode='quota');
    await page.locator('#download-offline').click();
    await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('存储空间不足'));
    await page.waitForFunction(()=>!document.querySelector('#download-offline').disabled);
    await page.evaluate(()=>{window.downloadMode='ok';window.packRequests=[];});
    await page.locator('#download-offline').click();
    await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('下载完成'),{},{timeout:120000});
    assert.equal(await page.locator('#offline-progress').evaluate(progress=>progress.value),catalog.count);
    const resumed=await page.evaluate(()=>window.packRequests);
    assert.ok(saved.every(url=>!resumed.includes(url)),'Resuming should not redownload verified packs');
    assert.equal(await page.evaluate(async()=>(await (await caches.open('sprout-stroke-packs-v1')).keys()).length),manifest.packs.length);
    await page.screenshot({path:`test-results/${name}-offline-settings.png`,fullPage:true});
    await page.evaluate(async()=>{
      const {saveTranscript,saveReply}=await import('./chat-history.js');
      const id=await saveTranscript('study','Offline archive question');
      await saveReply(id,{reply:'Offline archive answer',translation:''});
    });
    await page.evaluate(async()=>{
      await caches.open('little-sprout-obsolete');
      await navigator.serviceWorker.register('./sw.js?offline-upgrade-check=1');
    });
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.includes('offline-upgrade-check=1') && navigator.serviceWorker.controller.state==='activated');
    assert.equal(await page.evaluate(()=>caches.has('little-sprout-obsolete')),false);
    assert.equal(await page.evaluate(async()=>(await (await caches.open('sprout-stroke-packs-v1')).keys()).length),manifest.packs.length,'Shell upgrades must preserve the downloaded corpus');
    const target='猫';
    assert.ok(catalog.characters[target]);
    assert.equal(await page.evaluate(async target=>!!await caches.match(new URL(`./data/${target}.json`,location.href)),target),false,'The offline target must not have an individually cached stroke file');
    await page.locator('#close-azure').click();
    await context.setOffline(true);
    await page.reload();
    await page.locator('.activity.chinese').click();
    await page.locator('#han-search input').fill(target);
    await page.locator('#han-search button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('#animate')?.disabled===false);
    assert.match(await page.locator('#stroke-info').innerText(),new RegExp(`共 ${catalog.characters[target].strokes} 笔`));
    await page.locator('#parent-settings').click();
    await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('完整笔顺'));
    const archived=await page.evaluate(async()=>(await import('./chat-history.js')).listChatHistory());
    assert.equal(archived.entries[0].transcript,'Offline archive question');
    assert.equal(archived.entries[0].reply,'Offline archive answer','Text archive survives shell upgrades and offline reload without Azure');
    assert.equal(await page.locator('#chat-history').count(),0);
    await page.locator('#clear-offline').click();
    await page.waitForFunction(()=>document.querySelector('#offline-status').textContent.includes('已删除'));
    await page.locator('#close-azure').click();
    await page.locator('#han-search button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('#stroke-info')?.textContent.includes('笔顺加载失败'));
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${name}: all ${catalog.count} characters verified; corrupt/network/quota failures, pause/resume, full download, shell upgrade survival, offline unviewed-character playback and deletion passed.`);
  } finally {await browser.close();}
}
