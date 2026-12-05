import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {enableRetainedVoiceFeatures} from './test-support.mjs';

const icon=await sharp('dist/apple-touch-icon-kitty.png').metadata();
assert.equal(icon.width,180);
assert.equal(icon.height,180);
for(const [name,engine,options] of [
  ['chromium',chromium,{executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'}],
  ['webkit',webkit,{}]
]){
  const browser=await engine.launch({headless:true,...options});
  try {
    const context=await browser.newContext({serviceWorkers:'block'});
    await enableRetainedVoiceFeatures(context);
    await context.addInitScript(()=>{
      localStorage.setItem('sprout-azure-settings',JSON.stringify({endpoint:'https://input-test.openai.azure.com',deployment:'test',key:'fake-openai-key',enabled:true}));
      localStorage.setItem('sprout-speech-settings',JSON.stringify({region:'eastus',key:'fake-speech-key',enabled:true}));
      window.inputTest={sessions:[],tracks:[],native:0,started:true,pending:false};
      window.SpeechRecognition=class {start(){window.inputTest.native++;}};
      Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:async()=>{
        if(window.inputTest.denied)throw new DOMException('Denied','NotAllowedError');
        if(window.inputTest.pending)await new Promise(resolve=>window.inputTest.release=resolve);
        const track={stopped:false,stop(){this.stopped=true;}};
        window.inputTest.tracks.push(track);
        return {getTracks:()=>[track]};
      }}});
      window.SpeechSDK={
        PropertyId:{SpeechServiceConnection_InitialSilenceTimeoutMs:1,Speech_SegmentationSilenceTimeoutMs:2},
        ResultReason:{RecognizedSpeech:1,NoMatch:2},
        CancellationReason:{EndOfStream:1},
        CancellationErrorCode:{AuthenticationFailure:1,TooManyRequests:2,BadRequest:3},
        SpeechConfig:{fromSubscription:(key,region)=>({key,region,properties:{},setProperty(id,value){this.properties[id]=value;}})},
        AudioConfig:{fromStreamInput:()=>({close(){}})},
        SpeechRecognizer:class {
          static enableTelemetry(){}
          constructor(config){this.config=config;window.inputTest.sessions.push(this);}
          startContinuousRecognitionAsync(){if(window.inputTest.started)this.sessionStarted?.();}
          stopContinuousRecognitionAsync(done){
            if(window.inputTest.finalOnStop)this.recognized?.(null,{result:{text:window.inputTest.finalOnStop,reason:1}});
            done();
          }
          close(){this.closed=true;}
          result(text,final=false){
            (final?this.recognized:this.recognizing)?.(null,{result:{text,reason:1}});
          }
        }
      };
    });
    const page=await context.newPage(),requests=[],errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('https://input-test.openai.azure.com/**',async route=>{
      if(route.request().method()==='OPTIONS'){
        await route.fulfill({status:204,headers:{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'}});
        return;
      }
      requests.push(route.request().postDataJSON());
      await route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{choices:[{finish_reason:'stop',message:{content:JSON.stringify({reply:'Hello!',translation:'你好！'})}}]}});
    });
    await page.goto('http://127.0.0.1:4173/#talk');
    await page.locator('#sound').click();
    const mic=page.locator('#voice-mic');
    const result=(text,final=false)=>page.evaluate(({text,final})=>window.inputTest.sessions.at(-1).result(text,final),{text,final});
    await mic.click();
    await page.waitForFunction(()=>window.inputTest.sessions.length===1);
    assert.equal(await page.evaluate(()=>window.inputTest.sessions[0].config.speechRecognitionLanguage),'en-US');
    assert.equal(await page.evaluate(()=>window.inputTest.sessions[0].config.properties[2]),'5000','Azure segments each utterance after five seconds of silence');
    assert.equal(await mic.isEnabled(),true);
    assert.match(await mic.innerText(),/正在听…点击发送/);
    assert.match(await page.locator('#voice-status').innerText(),/停顿约 5 秒后自动发送/);
    assert.equal(await mic.locator('.voice-spinner').count(),1);
    assert.equal(await mic.locator('.voice-spinner').evaluate(icon=>getComputedStyle(icon).animationName),'voice-spin');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await mic.locator('.voice-spinner').evaluate(icon=>getComputedStyle(icon).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await mic.screenshot({path:`test-results/${name}-listening-spinner.png`});
    await result('Hello',false);
    assert.match(await page.locator('#voice-transcript').innerText(),/Hello/);
    assert.equal(requests.length,0);
    await result('Hello Kitty.',true);
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('朗读已关闭'));
    assert.equal(requests.length,1);
    assert.equal(requests[0].messages.at(-1).content,'Hello Kitty.');
    assert.equal(await page.evaluate(()=>window.inputTest.tracks[0].stopped),true);
    assert.equal(await mic.locator('.voice-spinner').count(),0,'Restore the idle microphone after the turn');
    await mic.click();
    await page.waitForFunction(()=>window.inputTest.sessions.length===2);
    await result('One more turn.',true);
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('朗读已关闭'));
    assert.equal(requests.length,2);
    assert.equal(await page.evaluate(()=>window.inputTest.native),0,'Configured Azure input does not call system recognition');

    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now()+1000));
    await mic.click();
    await page.waitForFunction(()=>window.inputTest.sessions.length===3);
    await result('A completed',false);
    await page.evaluate(()=>window.inputTest.finalOnStop='A completed manual turn.');
    await mic.click();
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('朗读已关闭'));
    assert.equal(requests.at(-1).messages.at(-1).content,'A completed manual turn.','Manual send waits for finalized recognition');
    await page.evaluate(()=>delete window.inputTest.finalOnStop);

    await page.evaluate(()=>window.inputTest.started=false);
    await mic.click();
    await page.waitForFunction(()=>window.inputTest.sessions.length===4);
    await page.clock.runFor(8000);
    assert.match(await page.locator('#voice-status').innerText(),/没有及时启动/);
    assert.equal(await page.evaluate(()=>window.inputTest.tracks.at(-1).stopped),true);
    await result('Late words',true);
    assert.equal(requests.length,3);
    await page.clock.resume();
    await page.evaluate(()=>{window.inputTest.started=true;window.inputTest.pending=true;});
    await mic.click();
    await page.waitForFunction(()=>!!window.inputTest.release);
    await page.locator('#cancel-voice').click();
    await page.evaluate(()=>{window.inputTest.pending=false;window.inputTest.release();});
    await page.waitForFunction(()=>window.inputTest.tracks.at(-1).stopped);
    assert.equal(requests.length,3,'Late microphone permission cannot restart a cancelled turn');

    await page.evaluate(()=>window.inputTest.denied=true);
    await mic.click();
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('权限未获允许'));
    await page.evaluate(()=>window.inputTest.denied=false);
    await mic.click();
    await page.waitForFunction(()=>window.inputTest.sessions.length===5);
    await page.evaluate(()=>window.inputTest.sessions.at(-1).canceled(null,{reason:0,errorCode:1}));
    assert.match(await page.locator('#voice-status').innerText(),/认证失败/);
    assert.equal(await page.evaluate(()=>window.inputTest.tracks.at(-1).stopped),true);
    assert.equal(await page.evaluate(()=>window.inputTest.native),0,'Azure failures never silently switch provider');
    await page.evaluate(()=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('sprout-chat-history',2);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('usage','readwrite');
        const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(Date.now());
        tx.objectStore('usage').put({day,count:500},'speech-daily');
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>reject(tx.error);
      };
      open.onerror=()=>reject(open.error);
    }));
    const tracks=await page.evaluate(()=>window.inputTest.tracks.length);
    await mic.click();
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('开启语音 500 次'));
    assert.equal(await page.evaluate(()=>window.inputTest.tracks.length),tracks,'Daily speech limit blocks capture before opening the microphone');
    assert.equal(requests.length,3);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(`${name}: Azure input, final-only submission, repeated turns, cancellation, startup timeout, permission/auth errors and daily speech limits passed.`);
  } finally {await browser.close();}
}
