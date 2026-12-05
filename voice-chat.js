import {isAzureEnabled,chatReply} from './azure.js';
import {saveTranscript,saveReply,reserveSpeechRequest} from './chat-history.js';
import {mountKittenHead} from './kitten.js';
import {startSpeech,cancelSpeech,speechDetails} from './speech.js';
import {createAzureRecognition} from './speech-input.js';

const MODES = {
  english:{name:'英语对话',icon:'Aa',subtitle:'LET’S SPEAK ENGLISH',lang:'en-US',hint:'试着说：Hello! I like cats.',welcome:'Hello! I’m Kitty. Let’s talk about something you like.',translation:'你好，我是小橘。我们聊聊你喜欢的东西吧！'},
  study:{name:'学习辅助',icon:'✎',subtitle:'LET’S FIGURE IT OUT',lang:'zh-CN',welcome:'遇到不会的地方没关系。说说你的问题，我们一步一步想。',translation:''},
  daily:{name:'日常对话',icon:'☀',subtitle:'A LITTLE CHAT',lang:'zh-CN',welcome:'我在这儿呢！今天有什么有趣的事情，想和我分享吗？',translation:''}
};
const MIC = '<svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><rect x="11" y="3" width="10" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2.3"/><path d="M7 15v2a9 9 0 0 0 18 0v-2M16 26v4m-5 0h10" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/></svg>';
const SPINNER = '<svg class="voice-spinner" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="currentColor" stroke-width="2.5" opacity=".25"/><path d="M16 4a12 12 0 0 1 12 12" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>';

export function mountVoiceChat(root, {isSoundOn}) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = () => window.isSecureContext && (speechDetails()?.enabled ? !!navigator.mediaDevices?.getUserMedia : !!Recognition);
  const conversations = {english:[],daily:[],study:[]};
  let mode = 'english', state = 'idle', disposed = false, revision = 0;
  let recognition, recognitionRequest, request, watchdog, noTextTimer, inactivityTimer;
  root.innerHTML = `<div class="page-top"><a class="back" href="#home">← 返回</a><div><h1>AI 对话</h1></div></div>
    <div class="voice-layout">
      <aside class="panel voice-aside"><span class="eyebrow">LET’S TALK</span><h2>今天聊什么？</h2><nav aria-label="对话类型">${Object.entries(MODES).map(([id,m])=>`<button class="voice-mode" data-mode="${id}" aria-pressed="${id==='english'}"><span class="mode-icon">${m.icon}</span><span>${m.name}<small>${m.subtitle}</small></span></button>`).join('')}</nav><div class="voice-aside-pet"></div></aside>
      <section class="panel voice-main">
        <div class="voice-heading"><div><span class="eyebrow" id="voice-eyebrow"></span><h2 id="voice-title"></h2></div><button class="secondary" id="new-conversation">重新开始</button></div>
        <div class="voice-messages" id="voice-messages" role="log" aria-label="与小橘的对话" aria-live="polite"></div>
        <div class="voice-composer">
          <p id="voice-transcript" class="voice-transcript"></p>
          <div class="voice-actions"><button class="mic-button" id="voice-mic" aria-label="开始语音输入">${MIC}<span>点击说话</span></button><button class="secondary" id="cancel-voice" hidden>取消本轮</button></div>
          <p class="voice-status" id="voice-status" role="status" aria-live="polite"></p>
          <p class="voice-hint" id="voice-hint"></p>
        </div>
      </section>
    </div>`;
  const find = selector => root.querySelector(selector);
  mountKittenHead(find('.voice-aside-pet'));
  const messages = find('#voice-messages');
  function status(text, error = false) {
    if (disposed) return;
    find('#voice-status').textContent = text;
    find('#voice-status').classList.toggle('error',error);
  }
  function updateControls() {
    if (disposed) return;
    const mic = find('#voice-mic');
    mic.disabled = !supported() || !isAzureEnabled() || !['idle','listening'].includes(state);
    mic.classList.toggle('listening',state==='listening');
    mic.setAttribute('aria-label',state==='listening'?'结束录音并发送':'开始语音输入');
    mic.querySelector('svg').outerHTML=state==='listening'?SPINNER:MIC;
    mic.querySelector('span').textContent=state==='starting'?'正在连接语音…':state==='listening'?'正在听…点击发送':state==='finishing'?'正在确认这一句…':state==='thinking'?'小橘在想…':state==='speaking'?'小橘在说话…':'点击说话';
    const cancel=find('#cancel-voice');
    cancel.hidden=state==='idle';
    cancel.textContent=state==='speaking'?'停止朗读':'取消本轮';
  }
  function idleMessage() {
    if(!supported())return '当前环境无法语音输入。请在支持语音识别的 iPad Safari 中打开 HTTPS 网站，并检查系统语音与麦克风设置。';
    if(!isAzureEnabled())return '';
    return '准备好啦，点击麦克风开始。';
  }
  function addMessage(text, {role='assistant',translation='',local=false}={}) {
    const wrapper=document.createElement('div');
    wrapper.className=`voice-message ${role}`;
    const label=document.createElement('span');
    label.className='voice-speaker';
    label.textContent=role==='user'?'我说':local?'小橘 · 开场提示':'小橘 · AI';
    const content=document.createElement('p');content.textContent=text;content.lang=MODES[mode].lang;
    wrapper.append(label,content);
    if(translation){const note=document.createElement('small');note.textContent=translation;wrapper.append(note);}
    messages.append(wrapper);
    while(messages.children.length>25)messages.firstElementChild.remove();
    messages.scrollTop=messages.scrollHeight;
  }
  function renderConversation() {
    const selected=MODES[mode];
    find('#voice-title').textContent=selected.name;
    find('#voice-eyebrow').textContent=selected.subtitle;
    find('#voice-hint').textContent=selected.hint || '';
    find('#voice-hint').hidden=!selected.hint;
    messages.replaceChildren();
    addMessage(selected.welcome,{translation:selected.translation,local:true});
    for(const turn of conversations[mode])addMessage(turn.content,{role:turn.role,translation:turn.translation});
    root.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
    status(idleMessage(),!supported());
    updateControls();
  }
  function stopCurrent() {
    revision++;
    clearListeningTimers();
    recognitionRequest?.abort();recognitionRequest=null;
    request?.abort();request=null;
    if(recognition){
      const previous=recognition;
      recognition=null;
      previous.onstart=previous.onresult=previous.onend=previous.onerror=null;
      previous.abort();
    }
    cancelSpeech();
    state='idle';
  }
  function clearListeningTimers() {
    clearTimeout(watchdog);
    clearTimeout(noTextTimer);
    clearTimeout(inactivityTimer);
  }
  function pause() {
    stopCurrent();
    if(disposed)return;
    find('#voice-transcript').textContent='';
    status(idleMessage(),!supported());
    updateControls();
  }
  function playReply(text,version) {
    if(!isSoundOn()){state='idle';status('收到小橘的回答啦。朗读已关闭，可以继续说。');updateControls();return;}
    state='speaking';status('正在准备朗读…');updateControls();
    const finish=(error)=>{
      if(disposed || version!==revision)return;
      state='idle';
      status(error?`回答已显示。${error.message}`:'轮到你啦，再点麦克风就可以说话。',!!error);
      updateControls();
    };
    startSpeech(text,MODES[mode].lang,{
      onStart:()=>{if(version===revision)status('小橘正在说话，听完后再点击麦克风。');},
      onEnd:()=>finish(),
      onError:finish
    });
  }
  async function send(text,version) {
    if(disposed || version!==revision)return;
    if(text.length>600){state='idle';status('这一句有点长，请分成短句再说，每次最多 600 个字。',true);updateControls();return;}
    state='thinking';status('小橘听到了，正在想怎么回答…');updateControls();
    find('#voice-transcript').textContent='';
    addMessage(text,{role:'user'});
    const controller=new AbortController();request=controller;
    try {
      const record=await saveTranscript(mode,text);
      if(disposed || version!==revision)return;
      const answer=await chatReply(mode,conversations[mode],text,{signal:controller.signal});
      if(disposed || version!==revision)return;
      await saveReply(record,answer);
      if(disposed || version!==revision)return;
      conversations[mode].push({role:'user',content:text},{role:'assistant',content:answer.reply,translation:answer.translation});
      conversations[mode]=conversations[mode].slice(-24);
      addMessage(answer.reply,{translation:answer.translation});
      playReply(answer.reply,version);
    } catch(error) {
      if(disposed || version!==revision || error.name==='AbortError')return;
      state='idle';status(error.message+' 这轮未完成，请重新说一次。',true);updateControls();
    } finally {if(request===controller)request=null;}
  }
  function finishListening() {
    if(!recognition || state!=='listening')return;
    clearListeningTimers();
    state='finishing';status('正在结束录音并确认这一句…');updateControls();
    recognition.stop();
    if(state==='finishing')watchdog=setTimeout(()=>{if(state==='finishing'){stopCurrent();status('语音识别没有及时结束，请再试一次。',true);updateControls();}},8000);
  }
  async function listen() {
    if(state==='listening'){finishListening();return;}
    if(state!=='idle' || !supported() || !isAzureEnabled())return;
    stopCurrent();
    const version=revision;
    const cloud=!!speechDetails()?.enabled;
    const controller=new AbortController();recognitionRequest=controller;
    state='starting';status(cloud?'正在连接 Azure 语音，请允许麦克风权限。':'正在开启麦克风，请在浏览器提示时允许权限。');updateControls();
    noTextTimer=setTimeout(()=>{
      if(version!==revision || !['starting','listening'].includes(state))return;
      const starting=state==='starting';
      pause();
      status(starting?'语音没有及时启动，已暂停。请检查麦克风权限和网络后再试。':'暂时没听到话，已暂停。想说的时候再点麦克风。',starting);
    },8000);
    let session;
    try {
      if(cloud)await reserveSpeechRequest();
      controller.signal.throwIfAborted();
      session=cloud?await createAzureRecognition(MODES[mode].lang,controller.signal):new Recognition();
      if(disposed || version!==revision){session.abort();return;}
      recognition=session;
    let finalText='',lastRecognized='';
    session.lang=MODES[mode].lang;session.continuous=false;session.interimResults=true;session.maxAlternatives=1;
    session.onstart=()=>{
      if(disposed || version!==revision)return;
      state='listening';updateControls();
      status('停顿约 5 秒后自动发送，也可以点击按钮发送。');
    };
    session.onresult=event=>{
      if(disposed || version!==revision)return;
      const final=[],partial=[];
      for(let index=0;index<event.results.length;index++){
        const result=event.results[index];
        (result.isFinal?final:partial).push(result[0].transcript);
      }
      finalText=final.join(MODES[mode].lang==='en-US'?' ':'').trim();
      const recognized=[finalText,...partial].join(' ').trim();
      find('#voice-transcript').textContent=recognized;
      if(recognized && recognized!==lastRecognized && state==='listening'){
        lastRecognized=recognized;
        clearTimeout(noTextTimer);
        clearTimeout(inactivityTimer);
        if(!cloud)inactivityTimer=setTimeout(()=>{if(version===revision)finishListening();},5000);
      }
    };
    session.onerror=event=>{
      if(disposed || version!==revision)return;
      const hints={
        'not-allowed':'麦克风或语音识别权限未获允许，请让家长在 Safari 和系统设置中开启。',
        'service-not-allowed':'系统语音识别服务不可用，请检查 Safari、系统语音和权限设置。',
        'audio-capture':'没有可用的麦克风，请检查设备是否被其他应用占用。',
        'network':'语音识别网络连接失败，请联网后再试。',
        'azure-auth':'Azure 语音识别认证失败，请检查 Speech 密钥和资源区域。',
        'azure-limit':'Azure 语音识别额度不足或请求过多，请稍后再试。',
        'azure-request':'Azure 语音识别请求不可用，请检查 Speech 资源和语言支持。',
        'azure-network':'Azure 语音识别连接失败，请检查网络和资源连接。未改用系统识别。',
        'no-speech':'这次没听清楚，请靠近一点再说。',
        'language-not-supported':'当前系统不支持这个识别语言，请检查设备语言和语音设置。',
        'aborted':'语音输入已取消，请重新点击麦克风。'
      };
      stopCurrent();status(hints[event.error]||'语音识别失败，请检查麦克风和系统语音设置后重试。',true);updateControls();
    };
    session.onend=()=>{
      if(disposed || version!==revision)return;
      clearListeningTimers();recognition=null;recognitionRequest=null;
      session.onstart=session.onresult=session.onend=session.onerror=null;
      if(finalText)void send(finalText,version);
      else {state='idle';status('这次没有识别到完整的话，请再说一次。',true);updateControls();}
    };
      session.start();
      watchdog=setTimeout(finishListening,30000);
    } catch(error) {
      if(disposed || version!==revision || controller.signal.aborted)return;
      stopCurrent();
      const message=error.name==='NotAllowedError'?'麦克风权限未获允许，请让家长检查设备和网站设置。'
        : error.name==='NotFoundError'?'没有可用的麦克风，请检查设备。'
        : cloud?error.message:'无法开启语音识别，请检查麦克风权限并重新点击。';
      status(message,true);updateControls();
    }
  }
  find('#voice-mic').onclick=listen;
  find('#cancel-voice').onclick=()=>{pause();status('已停止，不会继续录音或发送。');};
  find('#new-conversation').onclick=()=>{pause();conversations[mode]=[];renderConversation();};
  root.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>{
    if(button.dataset.mode===mode)return;
    pause();mode=button.dataset.mode;renderConversation();
  });
  const onVisibility=()=>{if(document.hidden)pause();};
  document.addEventListener('visibilitychange',onVisibility);
  renderConversation();
  return {
    pause,
    refreshSound(){if(state==='speaking' && !isSoundOn())pause();},
    dispose(){stopCurrent();disposed=true;Object.values(conversations).forEach(turns=>turns.length=0);document.removeEventListener('visibilitychange',onVisibility);}
  };
}
