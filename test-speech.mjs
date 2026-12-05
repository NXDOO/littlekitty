import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import {enableRetainedVoiceFeatures} from './test-support.mjs';

for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  try {
    const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1024,height:768}});
    await enableRetainedVoiceFeatures(context);
    await context.addInitScript(()=>{
      window.speechTest={audio:[],revoked:[],native:[],blocked:false};
      const revoke=URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL=url=>{window.speechTest.revoked.push(url);revoke(url);};
      window.Audio=class {
        constructor(url){this.url=url;window.speechTest.audio.push(this);}
        play(){return window.speechTest.blocked?Promise.reject(new DOMException('Blocked','NotAllowedError')):Promise.resolve();}
        pause(){this.paused=true;}
        removeAttribute(){this.removed=true;}
        load(){this.loaded=true;}
      };
      window.SpeechSynthesisUtterance=class {constructor(text){this.text=text;}};
      Object.defineProperty(window,'speechSynthesis',{value:{
        cancel(){},speak(speech){window.speechTest.native.push(speech);speech.onstart?.();}
      },configurable:true});
      window.SpeechRecognition=class {
        start(){window.speechTest.recognition=this;this.onstart?.();}
        abort(){}
        stop(){this.onend?.();}
      };
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})}});
      window.SpeechSDK={
        PropertyId:{SpeechServiceConnection_InitialSilenceTimeoutMs:1,Speech_SegmentationSilenceTimeoutMs:2},
        ResultReason:{RecognizedSpeech:1,NoMatch:2},
        CancellationReason:{EndOfStream:1},CancellationErrorCode:{},
        SpeechConfig:{fromSubscription:()=>({setProperty(){}})},
        AudioConfig:{fromStreamInput:()=>({close(){}})},
        SpeechRecognizer:class {
          static enableTelemetry(){}
          startContinuousRecognitionAsync(){window.speechTest.recognition=this;this.sessionStarted?.();}
          stopContinuousRecognitionAsync(done){done();}
          close(){}
        }
      };
    });
    const page=await context.newPage(),errors=[],requests=[];
    let responseMode='ok',release;
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('https://canadaeast.tts.speech.microsoft.com/**',async route=>{
      if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
      const body=route.request().postData(),headers=route.request().headers();
      requests.push({body,headers,url:route.request().url()});
      assert.equal(headers['ocp-apim-subscription-key'],'fake-speech-key');
      assert.equal(headers['x-microsoft-outputformat'],'audio-24khz-48kbitrate-mono-mp3');
      assert.equal(body.includes('fake-speech-key'),false);
      if(responseMode==='hold')await new Promise(resolve=>{release=resolve;});
      if(responseMode==='network'){await route.abort();return;}
      await route.fulfill({status:responseMode==='unauthorized'?401:200,
        contentType:responseMode==='invalid'?'text/plain':'audio/mpeg',body:Buffer.from([0xff,0xfb,0x90,0]),
        headers:{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}});
    });
    await context.route('https://speech-test.openai.azure.com/**',async route=>{
      if(route.request().method()==='OPTIONS'){await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});return;}
      await route.fulfill({json:{choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'你是怎么想的呢？',translation:''})}}]},headers:{'Access-Control-Allow-Origin':'*'}});
    });
    await page.goto('http://127.0.0.1:4173/#home');
    await page.locator('#parent-settings').click();
    await page.locator('#azure-connection').evaluate(details=>{details.open=true;});
    const layout=await page.evaluate(()=>{
      const dialog=document.querySelector('#azure-dialog').getBoundingClientRect(),close=document.querySelector('#close-azure').getBoundingClientRect(),summary=document.querySelector('#azure-connection summary').getBoundingClientRect();
      return {space:summary.top-dialog.top,overlap:close.bottom>summary.top};
    });
    assert.ok(layout.space>=50,'Move Azure title down with deliberate top spacing');
    assert.equal(layout.overlap,false,'Close control must not collide with the disclosure heading');
    await page.locator('#speech-settings summary').click();
    await page.locator('#speech-region').selectOption('canadaeast');
    await page.locator('#speech-key').fill('fake-speech-key');
    await page.locator('#speech-form button[type=submit]').click();
    assert.equal(requests.length,0,'Saving must not spend Speech usage');
    assert.equal(await page.locator('#speech-key').inputValue(),'');
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('试听…'));
    assert.match(requests.at(-1).body,/voice name="zh-CN-XiaoyouMultilingualNeural"/);
    assert.match(requests.at(-1).body,/<lang xml:lang="zh-CN">/);
    assert.match(requests.at(-1).body,/rate="-15%"/);
    await page.evaluate(()=>window.speechTest.audio.at(-1).onended());
    assert.match(await page.locator('#speech-status').innerText(),/试听完成/);
    assert.equal(await page.evaluate(()=>window.speechTest.revoked.length),1);
    await page.locator('#try-speech-en').click();
    await page.waitForFunction(()=>window.speechTest.audio.length===2);
    assert.match(requests.at(-1).body,/voice name="zh-CN-XiaoyouMultilingualNeural"/);
    assert.match(requests.at(-1).body,/<lang xml:lang="en-US">/);
    assert.doesNotMatch(requests.at(-1).body,/en-GB/);
    await page.locator('#close-azure').click();
    await page.waitForFunction(()=>window.speechTest.audio.at(-1).paused===true);
    assert.equal(await page.evaluate(()=>window.speechTest.audio.at(-1).paused),true,'Closing settings stops audition playback');
    await page.reload();
    await page.locator('#parent-settings').click();
    await page.locator('#speech-settings summary').click();
    assert.equal(await page.locator('#speech-region').inputValue(),'canadaeast');
    assert.equal(await page.locator('#speech-key').inputValue(),'','Never echo stored credentials');
    responseMode='unauthorized';
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('401'));
    assert.equal(await page.evaluate(()=>window.speechTest.native.length),0,'Failed Azure synthesis must not silently use a different voice');
    responseMode='invalid';
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('有效音频'));
    responseMode='network';
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('连接失败'));
    responseMode='ok';
    await page.evaluate(()=>{window.speechTest.blocked=true;});
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('浏览器阻止'));
    await page.evaluate(()=>{window.speechTest.blocked=false;});
    const revoked=await page.evaluate(()=>window.speechTest.revoked.length);
    assert.ok(revoked>0,'Revoke temporary audio URLs on playback failures');
    responseMode='hold';
    await page.locator('#try-speech-zh').click();
    await page.waitForFunction(()=>document.querySelector('#speech-status').textContent.includes('准备'));
    while(!release)await page.waitForTimeout(10);
    await page.locator('#close-azure').click();
    await page.waitForFunction(()=>!document.querySelector('#azure-dialog').open);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const count=await page.evaluate(()=>window.speechTest.audio.length);
    responseMode='ok';release();
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(()=>window.speechTest.audio.length),count,'Cancelled fetches must not produce late audio');
    await page.evaluate(async()=>{
      const {startSpeech}=await import('./speech.js');
      window.speechOutcome='';
      startSpeech('A & B <voice> "hello"','en-US',{onStart:()=>{window.speechOutcome='started';},onError:error=>{window.speechOutcome=error.message;}});
    });
    await page.waitForFunction(()=>window.speechOutcome==='started');
    assert.match(requests.at(-1).body,/A &amp; B &lt;voice&gt; &quot;hello&quot;/,'Escape text, never interpret AI output as SSML');
    await page.locator('#sound').click();
    assert.equal(await page.evaluate(()=>window.speechTest.audio.at(-1).paused),true,'Header mute must stop Azure audio');
    await page.locator('#sound').click();
    await page.evaluate(async()=>{
      const {saveAzure}=await import('./azure.js');
      saveAzure({endpoint:'https://speech-test.openai.azure.com',deployment:'test',key:'fake-openai-key'});
    });
    await page.goto('http://127.0.0.1:4173/#talk');
    await page.locator('[data-mode=study]').click();
    await page.locator('#voice-mic').click();
    await page.waitForFunction(()=>!!window.speechTest.recognition);
    await page.evaluate(()=>{
      window.speechTest.recognition.recognized(null,{result:{text:'七加五怎么算',reason:window.SpeechSDK.ResultReason.RecognizedSpeech}});
    });
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('正在说话'));
    assert.equal(await page.locator('#voice-mic').isDisabled(),true);
    assert.match(requests.at(-1).body,/你是怎么想的呢/);
    await page.locator('#cancel-voice').click();
    assert.equal(await page.evaluate(()=>window.speechTest.audio.at(-1).paused),true);
    assert.equal(await page.locator('#voice-mic').isEnabled(),true);
    await page.locator('.back').click();
    await page.locator('.activity.english').click();
    const before=requests.length;
    await page.locator('#pronounce').click();
    await page.waitForFunction(()=>window.speechTest.audio.at(-1)?.paused!==true);
    assert.ok(requests.length>before);
    assert.match(requests.at(-1).body,/voice name="zh-CN-XiaoyouMultilingualNeural"/);
    assert.match(requests.at(-1).body,/<lang xml:lang="en-US">/);
    await page.locator('#parent-settings').click();
    await page.locator('#speech-settings summary').click();
    await page.evaluate(()=>{
      window.originalSet=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){if(key==='sprout-speech-settings')throw new DOMException('Test quota','QuotaExceededError');return window.originalSet.call(this,key,value);};
    });
    await page.locator('#speech-region').selectOption('eastus');
    await page.locator('#speech-form button[type=submit]').click();
    assert.match(await page.locator('#speech-status').innerText(),/未能保存/);
    assert.equal(await page.evaluate(async()=>(await import('./speech.js')).speechDetails().region),'canadaeast');
    await page.evaluate(()=>{Storage.prototype.setItem=window.originalSet;});
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.locator('#speech-region').evaluate(select=>select.getBoundingClientRect().height>=44),'Speech region must have an iPad-sized touch target');
    assert.ok(await page.locator('#azure-dialog').evaluate(dialog=>dialog.scrollWidth<=dialog.clientWidth));
    await page.screenshot({path:`test-results/${name}-speech-settings.png`,fullPage:true});
    await page.locator('#clear-speech').click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('sprout-speech-settings')),null);
    assert.ok(await page.evaluate(()=>!!localStorage.getItem('sprout-azure-settings')),'Clearing Speech leaves working OpenAI config untouched');
    await page.locator('#close-azure').click();
    await page.locator('#pronounce').click();
    assert.equal(await page.evaluate(()=>window.speechTest.native.length),1,'Explicit clearing restores device voice');
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${name}: child voice routing, auditions, lifecycle, errors, SSML escaping, settings persistence, AI/dictionary integration and header layout passed. Audio and Azure are mocked.`);
  } finally {await browser.close();}
}
