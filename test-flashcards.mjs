import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {reviewDay,reviewQueue} from './flashcards.js';
import {VOCABULARY} from './vocabulary.js';

const now=Date.UTC(2026,11,4,15,59),day=reviewDay(now),words=Object.keys(VOCABULARY).slice(0,35);
const settings={dailyCount:10,spaced:true,bank:'foundation'};
const progress=Object.fromEntries(words.slice(0,9).map(word=>[word,{reviewedDay:day,due:now+86400000,reviewedAt:now}]));
progress[words[0]].due=now-1;
assert.deepEqual(reviewQueue(progress,words,settings,now),[words[0],words[9]],'A repeated due word consumes no additional daily slot');
assert.equal(reviewQueue({},[...words,...words],settings,now).length,10,'Deduplicate words across sources');
assert.equal(reviewDay(now),reviewDay(Date.UTC(2026,11,4,0)));
assert.notEqual(reviewDay(now),reviewDay(now+120000),'Reset the day at midnight in Shanghai, not UTC');
assert.equal(reviewQueue(progress,words,{...settings,spaced:false},now).length,1,'Daily practice also respects the unique-word quota');
assert.deepEqual(reviewQueue({[words[0]]:{due:now+86400000}},[words[0]],{...settings,spaced:false},now),[words[0]],'Disabling spacing ignores future review dates');
assert.equal(reviewQueue(progress,words,settings,now+120000).length,10,'Previous-day reviews do not use today’s quota');

for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  try{
    const context=await browser.newContext({viewport:{width:1024,height:768}});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date(now));
    await page.goto('http://127.0.0.1:4173/#cards');
    await page.locator('#flip').waitFor();
    assert.equal(await page.locator('#sound').isVisible(),false);
    assert.equal(await page.locator('#main').locator('.page-top p,.page-badge,.review-note,.big-emoji,#flip img').count(),0);
    assert.doesNotMatch(await page.locator('.review-status').innerText(),/慢慢来|记得更牢/);
    assert.deepEqual(await page.locator('#flip').evaluate(card=>{
      const style=getComputedStyle(card);
      return {background:style.backgroundColor,border:style.borderTopColor,width:style.borderBottomWidth,pink:style.boxShadow.includes('237, 185, 205')};
    }),{background:'rgb(255, 255, 255)',border:'rgb(213, 213, 213)',width:'1px',pink:true});
    async function openSettings(){
      await page.locator('#open-word-settings').click();
      await page.locator('#word-settings-dialog').waitFor();
    }
    async function configure(count,bank='foundation',spaced=true){
      await openSettings();
      await page.locator('#daily-word-count').selectOption(String(count));
      await page.locator('#word-bank').selectOption(bank);
      await page.locator('#spaced-review').setChecked(spaced);
      await page.locator('#word-settings-form button[type=submit]').click();
    }
    async function grade(){
      await page.locator('#flip').click();
      await page.locator('[data-rating=good]').click();
    }
    const savedProgress=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('sprout-review')||'{}'));
    await openSettings();
    assert.deepEqual(await page.locator('#daily-word-count option').evaluateAll(options=>options.map(option=>option.value)),['10','20','30']);
    await page.locator('#daily-word-count').selectOption('20');
    await page.locator('#cancel-word-settings').click();
    await openSettings();
    assert.equal(await page.locator('#daily-word-count').inputValue(),'10','Cancelling must not apply settings');
    await page.evaluate(()=>{
      window.originalSetItem=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){if(key==='sprout-word-settings')throw new DOMException('Test quota','QuotaExceededError');return window.originalSetItem.call(this,key,value);};
    });
    await page.locator('#daily-word-count').selectOption('20');
    await page.locator('#word-settings-form button[type=submit]').click();
    assert.match(await page.locator('#word-settings-status').innerText(),/未能保存/);
    assert.equal(await page.locator('#word-settings-dialog').isVisible(),true);
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;});
    await page.locator('#cancel-word-settings').click();
    await page.evaluate(()=>{
      Storage.prototype.setItem=function(key,value){if(key==='sprout-review')throw new DOMException('Test quota','QuotaExceededError');return window.originalSetItem.call(this,key,value);};
    });
    await grade();
    assert.match(await page.locator('#toast').innerText(),/未能保存/);
    assert.equal(await page.locator('#flip strong').innerText(),'苹果','Failed progress writes must keep the same revealed card');
    assert.equal(Object.keys(await savedProgress()).length,0);
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalSetItem;delete window.originalSetItem;});
    await page.locator('#flip').click();
    for(let index=0;index<10;index++)await grade();
    assert.match(await page.locator('#flash-content').innerText(),/小任务完成/);
    assert.equal(Object.keys(await savedProgress()).length,10);
    await page.reload();
    assert.match(await page.locator('#flash-content').innerText(),/小任务完成/,'Reload cannot reset the daily limit');
    await configure(20,'primary');
    assert.equal(await page.locator('#flip strong').innerText(),'grandmother');
    for(let index=0;index<10;index++)await grade();
    assert.equal(Object.keys(await savedProgress()).length,20,'Changing libraries must not reset completed words');
    await configure(30,'all');
    for(let index=0;index<10;index++)await grade();
    assert.equal(Object.keys(await savedProgress()).length,30);
    assert.match(await page.locator('#flash-content').innerText(),/小任务完成/);
    await page.evaluate(()=>{
      const progress=JSON.parse(localStorage.getItem('sprout-review'));
      progress.apple.due=Date.now()-1;
      localStorage.setItem('sprout-review',JSON.stringify(progress));
    });
    await page.reload();
    assert.equal(await page.locator('#flip strong').innerText(),'apple');
    await grade();
    assert.equal(Object.keys(await savedProgress()).length,30,'Repeating a word must not unlock an extra new word');
    assert.match(await page.locator('#flash-content').innerText(),/小任务完成/);
    await configure(10,'primary',false);
    assert.match(await page.locator('#flash-content').innerText(),/小任务完成/,'Lowering the limit or disabling spacing cannot reset today’s count');
    await page.clock.setFixedTime(new Date(now+120000));
    await page.reload();
    assert.match(await page.locator('.review-status').innerText(),/1 \/ 10/);
    assert.equal(await page.locator('#flip strong').innerText(),'animal','Daily practice rotates to previously unseen vocabulary');
    await page.screenshot({path:`test-results/${name}-flashcard-front.png`,fullPage:true});
    await page.locator('#flip').click();
    assert.match(await page.locator('#flip').innerText(),/动物/);
    assert.equal(await page.locator('#flip img,#flip svg,.big-emoji').count(),0);
    await page.screenshot({path:`test-results/${name}-flashcard-back.png`,fullPage:true});
    await page.evaluate(()=>navigator.serviceWorker.ready);
    await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    assert.equal(await page.locator('#flip strong').innerText(),'animal','Bundled vocabulary is available after a cold offline reload');
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await openSettings();
    assert.equal(await page.locator('#daily-word-count').inputValue(),'10');
    assert.equal(await page.locator('#word-bank').inputValue(),'primary');
    assert.equal(await page.locator('#spaced-review').isChecked(),false);
    assert.ok(await page.locator('#daily-word-count').evaluate(select=>select.getBoundingClientRect().height>=44),'Settings controls need iPad-sized touch targets');
    assert.ok(await page.locator('#word-settings-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth));
    await page.screenshot({path:`test-results/${name}-word-settings.png`,fullPage:true});
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${name}: card appearance, text-only flip, persistent daily quotas, settings, write failures, word banks, Shanghai rollover and cold offline access passed.`);
  }finally{await browser.close();}
}
