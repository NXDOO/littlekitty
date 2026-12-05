import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
const origin='https://sprout-test.openai.azure.com';
const entries={
  好:{words:['你好','好人','好朋友','美好','好看','好学'],idioms:['好事多磨','好言好语','好学不倦','花好月圆'].map(text=>({text,meaning:'认真读一读，和家长一起理解。'}))},
  学:{words:['学习','学生','学校','数学','自学','好学'],idioms:['学以致用','勤学好问','学无止境','好学不倦'].map(text=>({text,meaning:'学到的知识要认真想一想。'}))}
};
for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  try {
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1024,height:768}});
    const page=await context.newPage(),errors=[],requests=[];
    page.on('pageerror',error=>errors.push(error.message));
    let mode='ok',release;
    await context.route(origin+'/**',async route=>{
      if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
      const body=route.request().postDataJSON();requests.push(body);
      assert.equal(body.messages.length,2);
      assert.match(body.messages[0].content,/at most six/);
      assert.match(body.messages[0].content,/at most four/);
      const character=body.messages.at(-1).content;
      const selectedMode=mode;
      let data=structuredClone(entries[character]||{words:[],idioms:[]});
      if(selectedMode==='slow')await new Promise(resolve=>release=resolve);
      if(selectedMode==='too-many-words')data.words.push('好心');
      if(selectedMode==='too-many-idioms')data.idioms.push({text:'好自为之',meaning:'自己好好努力。'});
      if(selectedMode==='wrong-character')data.words=['苹果'];
      if(selectedMode==='duplicate')data.words=['你好','你好'];
      if(selectedMode==='malformed')data={words:['你好']};
      if(selectedMode==='markup')data.idioms[0].meaning='<img src=x onerror=alert(1)>';
      if(selectedMode==='empty')data={words:[],idioms:[]};
      const json=selectedMode==='filtered'?{choices:[{finish_reason:'content_filter',message:{content:null}}]}:
        {choices:[{finish_reason:'stop',message:{content:JSON.stringify(data)}}]};
      await route.fulfill({status:selectedMode==='rate'?429:200,json,headers:{'Access-Control-Allow-Origin':'*'}});
    });
    await page.goto('http://127.0.0.1:4173/#chinese');
    await page.locator('#han-words').waitFor();
    assert.equal(requests.length,0);
    assert.equal(await page.locator('#han-ai-status').textContent(),'');
    assert.equal(await page.locator('.han-ai-footer').isVisible(),false);
    assert.equal(await page.locator('.han-learning .panel').count(),2);
    assert.equal(await page.locator('#han-search input').inputValue(),'好');
    assert.equal(await page.locator('#han-words .word-pill').count(),6,'The initial character should include bundled word combinations');
    assert.equal(await page.locator('#han-idioms .han-idiom').count(),4,'The initial character should include bundled idioms');
    assert.equal(await page.locator('#han-words button,#han-idioms button').count(),0,'Hidden pronunciation should leave readable text, not inactive buttons');
    for(const [character,reading] of [['扑','pū'],['吕','lǚ'],['绿','lǜ']]){
      await page.locator('#han-search input').fill(character);
      await page.locator('#han-search button[type=submit]').click();
      await page.waitForFunction(reading=>document.querySelector('.pinyin')?.textContent.includes(reading),reading);
      await page.locator('.pinyin').screenshot({path:`test-results/${name}-pinyin-${character}.png`});
    }
    await page.locator('#han-search input').fill('好');
    await page.locator('#han-search button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('.pinyin')?.textContent.includes('hǎo'));
    const search=await page.locator('#han-search').boundingBox();
    const heading=await page.locator('.chinese-toolbar .page-top').boundingBox();
    assert.ok(search.width>340 && search.width<=460,'Dictionary search should be wider while staying beside the title');
    assert.ok((await page.locator('#han-search input').boundingBox()).width>=330,'The Chinese input field should have more writing space');
    assert.ok(Math.abs(search.y+search.height/2-heading.y-heading.height/2)<5,'Search should share the heading row on iPad');
    assert.ok((await page.locator('#han-canvas').boundingBox()).y<=300,'The writing grid should be visible higher on the page');
    await page.locator('#han-search input').focus();
    await page.getByRole('button',{name:'清空汉字',exact:true}).press('Enter');
    assert.equal(await page.locator('#han-search input').inputValue(),'');
    assert.equal(await page.locator('#han-search input').evaluate(input=>document.activeElement===input),true,'Clearing should preserve input focus');
    assert.equal(await page.getByRole('button',{name:'清空汉字',exact:true}).isVisible(),false);
    assert.equal(await page.locator('#han-error').textContent(),'','Clearing must not submit an empty query');
    assert.equal(await page.locator('#han-words .word-pill').count(),6,'Clearing should preserve the current learning result');
    assert.equal(requests.length,0);
    await page.locator('#han-search input').fill('好');
    await page.locator('#parent-settings').click();
    await page.locator('#azure-connection .connection-summary').click();
    await page.locator('#azure-endpoint').fill(origin);
    await page.locator('#azure-deployment').fill('my-chat-deployment');
    await page.locator('#azure-key').fill('test-only-not-a-real-azure-key');
    await page.locator('#enable-azure').click();
    await page.locator('#close-azure').click();
    assert.equal(requests.length,0,'Saving Azure settings must not perform an automatic lookup');
    await page.locator('#han-ai-retry').click();
    await page.waitForFunction(()=>document.querySelectorAll('#han-words .word-pill').length===6);
    assert.equal(await page.locator('#han-idioms .han-idiom').count(),4);
    const idiomPositions=await page.locator('.han-idiom').evaluateAll(items=>items.map(item=>({x:item.getBoundingClientRect().x,y:item.getBoundingClientRect().y})));
    assert.ok(Math.abs(idiomPositions[0].y-idiomPositions[1].y)<1 && idiomPositions[1].x>idiomPositions[0].x,'Idioms should use a compact two-column layout');
    assert.equal(await page.locator('#han-words-title').innerText(),'组词');
    assert.equal(await page.locator('#han-idioms-title').innerText(),'成语');
    const beforeReload=requests.length;
    await page.reload();
    await page.locator('#han-words .word-pill').first().waitFor();
    assert.equal(await page.locator('#han-search input').inputValue(),'好');
    assert.equal(await page.locator('#han-words .word-pill').count(),6);
    assert.equal(await page.locator('#han-idioms .han-idiom').count(),4);
    assert.equal(requests.length,beforeReload,'The default Chinese entry should not require Azure, even with saved settings');
    async function lookup(character){
      await page.locator('#han-search input').fill(character);
      await page.locator('#han-search button[type=submit]').click();
    }
    for(const nextMode of ['too-many-words','too-many-idioms','wrong-character','duplicate','malformed','filtered','rate']){
      mode=nextMode;await lookup('好');
      await page.waitForFunction(()=>document.querySelector('#han-ai-status')?.classList.contains('error'));
      assert.equal(await page.locator('#han-words .word-pill,#han-idioms .han-idiom-title').count(),0);
      assert.equal(await page.locator('#han-ai-retry').isVisible(),true);
    }
    mode='markup';await lookup('好');
    await page.waitForFunction(()=>document.querySelector('#han-idioms')?.textContent.includes('<img'));
    assert.equal(await page.locator('#han-idioms img').count(),0);
    mode='empty';await lookup('好');
    await page.waitForFunction(()=>document.querySelector('#han-ai-status')?.textContent.includes('AI 生成'));
    assert.equal(await page.locator('#han-words').innerText(),'不好意思，没有找到，你去翻翻字典吧。');
    assert.equal(await page.locator('#han-idioms').innerText(),'不好意思，没有找到，你去翻翻成语词典吧。');
    mode='slow';await lookup('好');
    await page.waitForFunction(()=>document.querySelector('#han-ai-status')?.textContent.includes('正在查询'));
    while(!release)await page.waitForTimeout(10);
    mode='ok';await lookup('学');
    await page.waitForFunction(()=>document.querySelector('#han-words')?.textContent.includes('学习'));
    release();
    await page.waitForTimeout(100);
    assert.match(await page.locator('#han-words').innerText(),/数学/);
    assert.doesNotMatch(await page.locator('#han-words').innerText(),/你好/);
    for(const viewport of [{width:1024,height:768},{width:834,height:1194},{width:390,height:844}]){
      await page.setViewportSize(viewport);
      await page.screenshot({path:`test-results/${name}-chinese-ai-${viewport.width}.png`,fullPage:true});
      const layout=await page.evaluate(()=>({
        width:innerWidth,scrollWidth:document.documentElement.scrollWidth,
        overflow:[...document.querySelectorAll('main *')].filter(element=>element.getBoundingClientRect().right>innerWidth+.5).slice(0,8).map(element=>({tag:element.tagName,id:element.id,className:element.className,right:element.getBoundingClientRect().right}))
      }));
      assert.ok(layout.scrollWidth<=layout.width,`${name} Chinese layout overflow: ${JSON.stringify(layout)}`);
    }
    await page.locator('#parent-settings').click();
    await page.locator('#azure-connection .connection-summary').click();
    await page.locator('#clear-azure').click();
    await page.locator('#close-azure').click();
    const before=requests.length;
    await lookup('好');
    await page.waitForFunction(()=>document.querySelector('.han-ai-footer')?.hidden);
    assert.equal(requests.length,before);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${name}: Chinese AI limits, separate panels, explicit errors, safe text, cancellation, credential changes and responsive layouts passed.`);
  } finally {await browser.close();}
}
