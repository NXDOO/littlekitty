import {chromium,webkit} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const catalog=JSON.parse(await readFile('dist/data/index.json','utf8'));
const characterFiles=(await readdir('dist/data')).filter(file=>file.endsWith('.json')&&[...file.slice(0,-5)].length===1);
assert.equal(catalog.count,9574);
assert.equal(Object.keys(catalog.characters).length,catalog.count);
assert.equal(characterFiles.length,catalog.count);
assert.equal(catalog.characters['龙'].strokes,5);
assert.ok(catalog.characters['行'].pinyin.includes('háng'));
assert.ok(catalog.characters['行'].pinyin.includes('xíng'));
assert.equal(catalog.characters['𰻞'],undefined);
await mkdir('test-results',{recursive:true});
for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  const context=await browser.newContext({viewport:{width:1194,height:834},hasTouch:true,deviceScaleFactor:1});
  await context.addInitScript(()=>{
    window.pronunciationTest={spoken:[],cancels:0};
    Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text;}},configurable:true});
    Object.defineProperty(window,'speechSynthesis',{value:{
      cancel(){window.pronunciationTest.cancels++;},
      speak(utterance){window.pronunciationTest.spoken.push({text:utterance.text,lang:utterance.lang});}
    },configurable:true});
  });
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto('http://127.0.0.1:4173');
  await page.locator('.activity').last().waitFor();
  assert.equal(await page.locator('.activity').count(),3);
  assert.deepEqual(await page.locator('.activity').evaluateAll(links=>links.map(link=>link.getAttribute('href'))),['#chinese','#english','#cards']);
  assert.equal(await page.locator('#sound').isVisible(),false);
  await page.evaluate(()=>localStorage.setItem('sprout-speech-settings',JSON.stringify({region:'eastus',key:'test-only-saved-speech-key',enabled:true})));
  await page.evaluate(async()=>{await (await import('./chat-history.js')).saveTranscript('english','Keep this saved conversation.');});
  const savedSpeech=await page.evaluate(()=>localStorage.getItem('sprout-speech-settings'));
  await page.locator('#parent-settings').click();
  assert.equal(await page.locator('#speech-settings').isVisible(),false);
  assert.equal(await page.locator('#azure-connection').isVisible(),true,'Dictionary Azure configuration remains available');
  assert.equal(await page.locator('.offline-settings').isVisible(),true);
  await page.locator('#close-azure').click();
  assert.equal(await page.locator('#help,#help-dialog').count(),0);
  assert.equal(await page.locator('.home-heading h1').innerText(),'今天，想探索什么？');
  assert.ok((await page.locator('.home-grid').boundingBox()).y<=190,'Home activities should move upward without removing the heading');
  const pinkControls=await page.evaluate(()=>{
    const isPink=element=>{
      const [red,green,blue]=getComputedStyle(element).backgroundColor.match(/\d+/g).map(Number);
      return red>green+20 && blue>=green+10;
    };
    return isPink(document.querySelector('#parent-settings'));
  });
  assert.equal(pinkControls,true,'Header controls should match the pink page theme');
  await page.locator('.cat-eye').waitFor();
  assert.equal(await page.locator('.cat-art animateTransform').count(),0,'All supplied motion must honor reduced motion');
  assert.equal(await page.locator('.cat-wave-arm').evaluate(arm=>getComputedStyle(arm).visibility),'hidden');
  const blinkScale=await page.locator('.cat-eye').first().evaluate(eye=>{
    for(const animation of eye.getAnimations()){
      if(animation.effect.getTiming().duration<12000)throw new Error('Blinks should be widely spaced');
      animation.pause();animation.currentTime=9800;
    }
    return new DOMMatrix(getComputedStyle(eye).transform).m22;
  });
  assert.ok(blinkScale<.1,'The eyelid should actually close during a blink');
  const openScale=await page.locator('.cat-eye').first().evaluate(eye=>{
    for(const animation of eye.getAnimations())animation.currentTime=1000;
    return new DOMMatrix(getComputedStyle(eye).transform).m22;
  });
  assert.ok(openScale>.95,'The eyelid should reopen');
  const mouthScales=await page.locator('.cat-mouth').evaluate(mouth=>{
    const animation=mouth.getAnimations()[0];
    animation.pause();animation.currentTime=4950;
    const small=new DOMMatrix(getComputedStyle(mouth).transform).m22;
    animation.currentTime=7150;
    return [small,new DOMMatrix(getComputedStyle(mouth).transform).m22];
  });
  assert.ok(mouthScales[0]<.3 && mouthScales[1]>.7,'The mouth should become smaller and reopen');
  const glance=await page.locator('.cat-gaze').first().evaluate(eye=>{
    for(const animation of eye.getAnimations()){animation.pause();animation.currentTime=3000;}
    return new DOMMatrix(getComputedStyle(eye).transform).m41;
  });
  assert.ok(glance>2,'The pupils should move, not just blink');
  await page.locator('.pet-button').dispatchEvent('pointermove',{clientX:9999,clientY:9999,pointerType:'mouse'});
  assert.equal(await page.locator('.is-looking').count(),1);
  await page.waitForFunction(()=>new DOMMatrix(getComputedStyle(document.querySelector('.cat-gaze')).transform).m41>2.9);
  await page.locator('.pet-button').dispatchEvent('pointercancel');
  assert.equal(await page.locator('.is-looking').count(),0);
  await page.screenshot({path:`test-results/${name}-home.png`,fullPage:true});
  await page.getByRole('button',{name:/点点小橘/}).tap();
  assert.match(await page.locator('.speech strong').innerText(),/打招呼/);
  assert.equal(await page.locator('.is-looking').count(),0);
  const waveAngles=[];
  for(const time of [690,1110,1530,1950,2370,2790]){
    waveAngles.push(await page.locator('.pet-button').evaluate((button,time)=>{
      for(const arm of button.querySelectorAll('.cat-wave-arm,.cat-rest-arm')){
        for(const animation of arm.getAnimations()){animation.pause();animation.currentTime=time;}
      }
      return new DOMMatrix(getComputedStyle(button.querySelector('.cat-wave-arm')).transform).m12;
    },time));
  }
  assert.ok(waveAngles.every((angle,index)=>index%2===0?angle<-.1:angle>.1),'The raised paw should wave back and forth three times');
  assert.equal(await page.locator('.cat-rest-arm').evaluate(arm=>getComputedStyle(arm).visibility),'hidden');
  await page.screenshot({path:`test-results/${name}-kitten-wave.png`,fullPage:true});
  await page.getByRole('button',{name:/点点小橘/}).tap();
  assert.equal(await page.locator('.cat-wave-arm').evaluate(arm=>arm.getAnimations()[0].currentTime),2790,'Repeated taps must not restart or queue waving');
  const endingPose=await page.locator('.cat-wave-arm').evaluate(arm=>{
    arm.getAnimations()[0].currentTime=2950;
    const style=getComputedStyle(arm),matrix=new DOMMatrix(style.transform);
    return {opacity:style.opacity,angle:Math.atan2(matrix.m12,matrix.m11)*180/Math.PI};
  });
  assert.equal(endingPose.opacity,'1','The paw must not fade out before returning to rest');
  assert.ok(Math.abs(endingPose.angle)<=8,'The waving paw must stay raised until the direct switch to the resting arm');
  await page.locator('.pet-button').evaluate(button=>{
    for(const arm of button.querySelectorAll('.cat-wave-arm,.cat-rest-arm')){
      for(const animation of arm.getAnimations())animation.play();
    }
  });
  await page.waitForFunction(()=>!document.querySelector('.pet-button').classList.contains('is-waving'));
  assert.equal(await page.locator('.cat-wave-arm').evaluate(arm=>getComputedStyle(arm).visibility),'hidden');
  assert.equal(await page.locator('.cat-rest-arm').evaluate(arm=>getComputedStyle(arm).visibility),'visible','The resting arm must return after waving');
  await page.getByRole('button',{name:/点点小橘/}).press('Enter');
  assert.equal(await page.locator('.is-waving').count(),1,'Keyboard activation should also greet');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>!document.querySelector('.pet-button').classList.contains('is-waving'));
  assert.equal(await page.locator('.cat-eye').first().evaluate(eye=>getComputedStyle(eye).animationName),'none');
  await page.getByRole('button',{name:/点点小橘/}).tap();
  assert.equal(await page.locator('.is-waving').count(),0,'Reduced motion should keep the resting pose');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.getByRole('link',{name:/汉语字典/}).click();
  await page.waitForFunction(()=>document.querySelector('#animate')?.disabled===false);
  assert.ok(await page.locator('#animate').evaluate(button=>{
    const [red,green,blue]=getComputedStyle(button).backgroundColor.match(/\d+/g).map(Number);
    return red>green+20 && blue>green+10;
  }),'Primary learning buttons should use the pink accent');
  assert.equal(await page.locator('#library-state,.page-top p,.page-badge').count(),0);
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  assert.match(await page.locator('#stroke-info').innerText(),/共 6 笔/);
  assert.equal(await page.getByText('试试这些字',{exact:true}).count(),0);
  assert.equal(await page.locator('[data-char]').count(),0,'Single-character lookups should not show a shortcut row');
  await page.locator('#step').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info').textContent.includes('第 1 / 6'));
  await page.locator('#han-search input').fill('好学');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-char]').length===2);
  await page.locator('[data-char="学"]').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info').textContent.includes('共 8 笔'));
  await page.locator('#han-search input').fill('龙');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info')?.textContent.includes('共 5 笔'));
  assert.equal(await page.locator('[data-char]').count(),0,'Searching a single character should remove multi-character selection');
  assert.match(await page.locator('.pinyin').innerText(),/lóng/);
  assert.equal(await page.locator('.han-ai-footer').isVisible(),false);
  await page.waitForFunction(async()=>Boolean(await caches.match(new URL('./data/龙.json',location.href))));
  await page.locator('#han-search input').fill('蝴蝶');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info')?.textContent.includes('共 15 笔'));
  assert.match(await page.locator('.pinyin').innerText(),/hú/);
  await page.locator('[data-char="蝶"]').click();
  await page.waitForFunction(()=>document.querySelector('.pinyin')?.textContent.includes('dié'));
  await page.waitForFunction(()=>document.querySelector('#animate')?.disabled===false);
  assert.equal(await page.locator('#han-search input').inputValue(),'蝴蝶');
  await page.locator('#step').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info').textContent.includes('第 1 / 15'));
  await page.screenshot({path:`test-results/${name}-chinese.png`,fullPage:true});
  await page.locator('#han-search input').fill('行');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('.pinyin')?.textContent.includes('háng'));
  assert.match(await page.locator('#han-result').innerText(),/多音字/);
  await page.locator('#han-search input').fill('𰻞');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#han-result')?.textContent.includes('暂未收录'));
  assert.equal(await page.locator('#animate').count(),0);
  await page.locator('#han-search input').fill('<script>');
  await page.locator('#han-search button[type=submit]').click();
  assert.match(await page.locator('#han-error').innerText(),/请输入汉字/);
  await page.locator('.back').click();
  await page.getByRole('link',{name:/英语词典/}).click();
  assert.equal(await page.locator('.english-toolbar .page-top p,.page-badge,[data-word]').count(),0);
  assert.equal(await page.locator('#word-result .word-emoji,#word-result img').count(),0,'The dictionary should not show placeholder illustrations');
  await page.locator('#word-search input').focus();
  await page.getByRole('button',{name:'清空英语单词',exact:true}).tap();
  assert.equal(await page.locator('#word-search input').inputValue(),'');
  assert.equal(await page.locator('#word-search input').evaluate(input=>document.activeElement===input),true,'Touch clearing should keep focus in the English input');
  assert.equal(await page.getByRole('button',{name:'清空英语单词',exact:true}).isVisible(),false);
  assert.equal(await page.locator('#word-result h2').innerText(),'apple','Clearing must not query or replace the current result');
  await page.locator('#word-search input').fill('apple');
  assert.doesNotMatch(await page.locator('main').innerText(),/本地示例|本地释义|无需调用 AI|单词探索站/);
  assert.equal(await page.locator('#pronounce').isVisible(),false);
  assert.equal(await page.locator('#pronounce-example').isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>window.pronunciationTest.spoken),[]);
  for(const viewport of [{width:1024,height:768},{width:834,height:1194},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`English overflow at ${viewport.width}`);
    const word=await page.locator('.word-heading').boundingBox();
    const translation=await page.locator('.word-translation').boundingBox();
    assert.ok(translation.x>word.x && Math.abs(translation.y+translation.height/2-word.y-word.height/2)<2,'English and Chinese should sit side by side');
    if(viewport.width===1024){
      const input=await page.locator('#word-search input').boundingBox();
      const title=await page.locator('.english-toolbar .page-top').boundingBox();
      assert.ok(input.width>=330);
      assert.ok(Math.abs(input.y+input.height/2-title.y-title.height/2)<5,'English search should share the title row');
    }
    await page.screenshot({path:`test-results/${name}-english-${viewport.width}.png`,fullPage:true});
  }
  await page.setViewportSize({width:1194,height:834});
  await page.locator('#word-search input').fill('rabbit');
  await page.locator('#word-search button[type=submit]').click();
  assert.match(await page.locator('#word-result').innerText(),/兔子/);
  await page.locator('#add-word').click();
  assert.ok(await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-review')).rabbit));
  await page.locator('#word-search input').fill('<img src=x onerror=alert(1)>');
  await page.locator('#word-search button[type=submit]').click();
  assert.equal(await page.locator('#word-result img').count(),0);
  await page.locator('.back').click();
  await page.goto('http://127.0.0.1:4173/#talk');
  await page.locator('.activity.cards').waitFor();
  assert.equal(new URL(page.url()).hash,'#home','Old installed conversation URLs return to the learning home');
  assert.equal(await page.locator('#voice-mic,[data-mode]').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('sprout-speech-settings')),savedSpeech);
  assert.equal(await page.evaluate(async()=>(await (await import('./chat-history.js')).listChatHistory()).total),1,'Hiding conversation must not delete its archive');
  await page.getByRole('link',{name:/背单词/}).click();
  assert.equal(await page.locator('[data-rating="good"]').isDisabled(),true);
  await page.locator('#flip').click();
  assert.match(await page.locator('#flip').innerText(),/兔子/);
  assert.deepEqual(await page.evaluate(()=>window.pronunciationTest.spoken),[],'Flipping a card must not start hidden speech');
  const before=Date.now();
  await page.locator('[data-rating="good"]').click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-review')).rabbit);
  assert.ok(saved.due>=before+86400000);
  await page.reload();
  assert.equal(await page.locator('#flip strong').innerText(),'apple','New bundled words fill the remaining daily slots after a saved dictionary card');
  assert.match(await page.locator('.review-status').innerText(),/2 \/ 10/);
  await page.goto('http://127.0.0.1:4173/#home');
  await page.evaluate(()=>navigator.serviceWorker.ready);
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await page.locator('.activity').first().waitFor();
  await page.locator('.cat-art').waitFor();
  await page.locator('.activity.chinese').click();
  await page.waitForFunction(()=>document.querySelector('#animate')?.disabled===false);
  await page.locator('#han-search input').fill('龙');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info')?.textContent.includes('共 5 笔'));
  await page.locator('#han-search input').fill('猫');
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#stroke-info')?.textContent.includes('笔顺加载失败'));
  assert.equal(await page.locator('#animate').isDisabled(),true);
  await context.setOffline(false);
  await page.locator('#han-search button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#animate')?.disabled===false);
  assert.match(await page.locator('#stroke-info').innerText(),/共 11 笔/);
  for(const viewport of [{width:1024,height:768},{width:834,height:1194},{width:390,height:844}]){
    await page.setViewportSize(viewport);
    await page.goto('http://127.0.0.1:4173/#home');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`Overflow at ${viewport.width}`);
    await page.locator('.activity.cards').waitFor();
    const rows=await page.locator('.activity').evaluateAll(links=>links.map(link=>{
      const copy=link.querySelector('.activity-copy').getBoundingClientRect();
      const preview=link.querySelector('.activity-preview').getBoundingClientRect();
      return {top:link.getBoundingClientRect().top,left:copy.left,right:preview.left,centerDelta:Math.abs(copy.top+copy.height/2-preview.top-preview.height/2)};
    }));
    assert.ok(rows.every((row,index)=>row.right>row.left && row.centerDelta<2 && (!index || row.top>rows[index-1].top)),`Three horizontal rows with left text and right previews at ${viewport.width}`);
    await page.screenshot({path:`test-results/${name}-${viewport.width}.png`,fullPage:true});
  }
  assert.deepEqual(errors,[]);
  console.log(`${name}: full-corpus search, multi-character selection, polyphonic readings, unknown characters, offline cache/retry, stroke animation and existing app checks passed.`);
  await browser.close();
}
