import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
const origin='https://sprout-test.openai.azure.com';
const fakeKey='test-only-not-a-real-azure-key';
const entry={found:true,meaning:'长颈鹿',ipa:'/dʒəˈrɑːf/',example:'A giraffe is tall.',translation:'长颈鹿很高。'};
function completion(data){return {choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]};}
for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  const context=await browser.newContext({viewport:{width:1024,height:768},serviceWorkers:'block'});
  const page=await context.newPage();
  async function openSettings(){
    await page.getByRole('button',{name:'家长设置',exact:true}).click();
    if(!await page.locator('#azure-connection').evaluate(details=>details.open))await page.locator('#azure-connection .connection-summary').click();
  }
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let requests=0,mode='ok';
  await context.route(origin+'/**',async route=>{
    if(route.request().method()==='OPTIONS'){
      await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
      return;
    }
    requests++;
    assert.equal(route.request().url(),origin+'/openai/v1/chat/completions');
    assert.equal(route.request().headers().authorization,'Bearer '+fakeKey);
    const body=route.request().postDataJSON();
    assert.equal(body.model,'my-chat-deployment');
    assert.deepEqual(body.response_format,{type:'json_object'});
    assert.equal(body.messages.length,2);
    assert.ok(!JSON.stringify(body).includes(fakeKey));
    if(mode==='network'){await route.abort('failed');return;}
    const status=mode==='rate'?429:mode==='unauthorized'?401:200;
    let response=mode==='missing'?completion({...entry,found:false}):mode==='malformed'?completion({found:true,meaning:'incomplete'}):completion(entry);
    if(mode==='markup')response=completion({...entry,meaning:'<img src=x onerror=alert(1)>',example:'<script>window.injected=true</script>'});
    if(mode==='filtered')response={choices:[{finish_reason:'content_filter',message:{content:null}}]};
    if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,300));
    await route.fulfill({status,json:response,headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.goto('http://127.0.0.1:4173/#english');
  await page.locator('#word-result h2').waitFor();
  await page.locator('#parent-settings').click();
  assert.equal(await page.locator('#azure-form').isVisible(),false,'Azure setup should be collapsed by default');
  assert.equal(await page.locator('.connection-subtitle').innerText(),'妈妈的基础设置');
  assert.doesNotMatch(await page.locator('#azure-dialog').innerText(),/尚未设置 Azure|用于汉语组词|请在 iPad 实际使用/);
  assert.equal(await page.locator('#offline-title').isVisible(),true,'Offline downloads should remain accessible without expanding Azure setup');
  await page.locator('#azure-connection .connection-summary').press('Enter');
  assert.equal(await page.locator('#azure-form').isVisible(),true,'Setup should expand from the keyboard');
  await page.locator('#azure-endpoint').fill('https://sprout-test.openai.azure.com.evil.example');
  await page.locator('#azure-deployment').fill('my-chat-deployment');
  await page.locator('#azure-key').fill(fakeKey);
  await page.locator('#enable-azure').click();
  await page.waitForFunction(()=>document.querySelector('#azure-status').textContent.includes('不要填写'));
  assert.equal(requests,0);
  await page.locator('#azure-endpoint').fill(origin+'/openai/v1/');
  await page.locator('#enable-azure').click();
  await page.locator('#azure-status').waitFor({state:'hidden'});
  assert.equal(requests,0,'Saving settings must not make a billable test request');
  assert.equal(await page.locator('#azure-key').inputValue(),'');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-azure-settings')).key),fakeKey);
  assert.equal(await page.evaluate(()=>JSON.stringify({...sessionStorage}).includes('test-only')),false);
  await page.locator('#close-azure').click();
  await page.reload();
  await page.locator('#word-result h2').waitFor();
  await openSettings();
  assert.equal(await page.locator('#azure-status').isVisible(),false);
  assert.equal(await page.locator('#azure-key').inputValue(),'','Saved keys should not be echoed into the form');
  assert.equal(requests,0,'Reloading a saved configuration must not send a test request');
  await page.evaluate(()=>{
    window.originalSetItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='sprout-azure-settings')throw new DOMException('Storage full','QuotaExceededError');
      return window.originalSetItem.call(this,key,value);
    };
  });
  await page.locator('#azure-deployment').fill('different-deployment');
  await page.locator('#enable-azure').click();
  await page.waitForFunction(()=>document.querySelector('#azure-status').textContent.includes('无法在本机保存'));
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-azure-settings')).deployment),'my-chat-deployment');
  await page.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;});
  await page.locator('#close-azure').click();
  await openSettings();
  assert.equal(await page.locator('#azure-deployment').inputValue(),'my-chat-deployment');
  await page.locator('#enable-azure').click();
  await page.locator('#azure-status').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-azure-settings')).key),fakeKey,'A blank saved-key field should retain the existing key');
  assert.equal(requests,0);
  await page.locator('#close-azure').click();
  async function lookup(word){
    await page.locator('#word-search input').fill(word);
    await page.locator('#word-search button[type=submit]').click();
  }
  await lookup('giraffe');
  await page.waitForFunction(()=>document.querySelector('#word-result').textContent.includes('长颈鹿'));
  assert.match(await page.locator('#word-result').innerText(),/AI 生成/);
  await page.locator('#add-word').click();
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-review')).giraffe);
  assert.equal(stored.entry.source,'azure-ai');
  await page.locator('.back').click();
  await page.locator('.activity.cards').click();
  await page.locator('#flip').click();
  assert.match(await page.locator('#flip').innerText(),/长颈鹿/);
  await page.locator('[data-rating="again"]').click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-review')).giraffe.entry.source),'azure-ai');
  await page.goto('http://127.0.0.1:4173/#english');
  for(const [nextMode,message] of [
    ['missing','未能提供'],['malformed','不完整'],['filtered','被过滤'],
    ['rate','429'],['unauthorized','401'],['network','CORS']
  ]){
    mode=nextMode;await lookup('elephant');
    await page.waitForFunction(text=>document.querySelector('#word-result').textContent.includes(text),message);
    assert.equal(await page.locator('#add-word').count(),0);
  }
  mode='markup';await lookup('elephant');
  await page.locator('#add-word').waitFor();
  assert.equal(await page.locator('#word-result img, #word-result script').count(),0);
  await page.locator('#add-word').click();
  await page.locator('.back').click();
  await page.locator('.activity.cards').click();
  await page.locator('#flip').click();
  assert.equal(await page.locator('#flip script,#flip img').count(),0);
  assert.match(await page.locator('#flip').innerText(),/script/);
  await page.goto('http://127.0.0.1:4173/#english');
  mode='slow';await lookup('tiger');
  await lookup('apple');
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#word-result h2').innerText(),'apple');
  mode='ok';
  await openSettings();
  await page.evaluate(()=>{
    window.originalRemoveItem=Storage.prototype.removeItem;
    Storage.prototype.removeItem=function(key){
      if(key==='sprout-azure-settings')throw new DOMException('Blocked','SecurityError');
      return window.originalRemoveItem.call(this,key);
    };
  });
  await page.locator('#clear-azure').click();
  assert.match(await page.locator('#azure-status').innerText(),/未能删除/);
  assert.equal(await page.locator('#parent-settings').evaluate(button=>button.classList.contains('azure-active')),false);
  await page.evaluate(()=>{Storage.prototype.removeItem=window.originalRemoveItem;});
  await page.locator('#clear-azure').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('sprout-azure-settings')),null);
  await page.locator('#close-azure').click();
  const before=requests;
  await lookup('tiger');
  assert.match(await page.locator('#word-result').innerText(),/家长设置/);
  assert.equal(requests,before);
  await page.reload();
  await page.locator('#word-result h2').waitFor();
  await page.locator('#parent-settings').click();
  assert.equal(await page.locator('#azure-key').inputValue(),'');
  assert.equal(await page.locator('#azure-status').isVisible(),false);
  await page.locator('#close-azure').click();
  await lookup('giraffe');
  await page.locator('#word-result h2').waitFor();
  assert.match(await page.locator('#word-result').innerText(),/长颈鹿/);
  assert.equal(requests,before);
  assert.equal(await page.locator('#help,#help-dialog').count(),0);
  await page.evaluate(()=>localStorage.setItem('sprout-azure-settings','{broken'));
  await page.reload();
  await page.locator('#word-result h2').waitFor();
  await page.locator('#parent-settings').click();
  assert.match(await page.locator('#azure-status').innerText(),/已损坏/);
  assert.equal(await page.locator('#azure-form').isVisible(),true,'Restoration errors should expand setup so the error is visible');
  await page.locator('#clear-azure').click();
  assert.equal(await page.locator('#azure-status').isVisible(),false);
  await page.locator('#close-azure').click();
  await page.setViewportSize({width:390,height:844});
  await page.locator('#parent-settings').click();
  assert.equal(await page.locator('#azure-form').isVisible(),false,'Reopening ordinary settings should start collapsed');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.screenshot({path:`test-results/${name}-azure-settings.png`,fullPage:true});
  assert.deepEqual(errors,[]);
  await browser.close();
  console.log(`${name}: mocked Azure setup, endpoint validation, credential lifecycle, lookup errors, safe rendering, cards and cancellation passed. No live Azure request was made.`);
}
