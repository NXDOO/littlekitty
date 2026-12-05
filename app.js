import {validWord,isAzureEnabled,connectionDetails,clearAzure,saveAzure,restoreAzure,suspendAzure,explainWord,explainCharacter,validateEntry} from './azure.js';
import {mountVoiceChat} from './voice-chat.js';
import {mountKitten} from './kitten.js';
import {mountOfflineSettings} from './offline.js';
import {mountFlashcards} from './flashcards.js';
import {startSpeech,cancelSpeech,suspendSpeech,mountSpeechSettings} from './speech.js';
const $ = (selector) => document.querySelector(selector);
const main = $('#main');
const VOICE_FEATURES_ENABLED = false;
let sound = VOICE_FEATURES_ENABLED;
let writer = null;
let stroke = 0;
let hanLoad = 0;
let toastTimer;
let catalogPromise;
let lookupController;
let voiceChat;
let learningController;
function wordEntry(word) {
  if (Object.hasOwn(dictionary,word)) return dictionary[word];
  const saved = Object.hasOwn(progress,word) ? progress[word]?.entry : null;
  return saved?.source === 'azure-ai' && validateEntry(saved) ? saved : null;
}
function getCatalog() {
  if (!catalogPromise) {
    catalogPromise = fetch('./data/index.json').then(async response => {
      if (!response.ok) throw new Error(`Character index: ${response.status}`);
      const catalog = await response.json();
      if (!catalog.characters || !Number.isInteger(catalog.count)) throw new Error('Invalid character index');
      return catalog;
    }).catch(error => { catalogPromise = null; throw error; });
  }
  return catalogPromise;
}
const escapeHTML = (text) => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dictionary = {
  apple:{ipa:'/ˈæp.əl/',meaning:'苹果',emoji:'🍎',example:'I have a red apple.',translation:'我有一个红苹果。'},
  cat:{ipa:'/kæt/',meaning:'猫',emoji:'🐈',example:'The cat is sleeping.',translation:'小猫正在睡觉。'},
  dog:{ipa:'/dɒɡ/',meaning:'狗',emoji:'🐕',example:'This is my dog.',translation:'这是我的小狗。'},
  sun:{ipa:'/sʌn/',meaning:'太阳',emoji:'☀️',example:'The sun is warm.',translation:'太阳暖洋洋的。'},
  book:{ipa:'/bʊk/',meaning:'书',emoji:'📚',example:'I like this book.',translation:'我喜欢这本书。'},
  happy:{ipa:'/ˈhæp.i/',meaning:'开心的',emoji:'😊',example:'I am happy today.',translation:'我今天很开心。'},
  blue:{ipa:'/bluː/',meaning:'蓝色；蓝色的',emoji:'🦋',example:'The sky is blue.',translation:'天空是蓝色的。'},
  rabbit:{ipa:'/ˈræb.ɪt/',meaning:'兔子',emoji:'🐇',example:'The rabbit has long ears.',translation:'兔子有长长的耳朵。'},
  hello:{ipa:'/həˈləʊ/',meaning:'你好',emoji:'👋',example:'Hello, my friend!',translation:'你好，我的朋友！'},
  school:{ipa:'/skuːl/',meaning:'学校',emoji:'🏫',example:'I go to school.',translation:'我去上学。'}
};
const starterCharacterLearning={
  words:['你好','好人','好朋友','好看','好听','好学'],
  idioms:[
    {text:'勤学好问',meaning:'认真学习，遇到不懂的就多问。'},
    {text:'好学不倦',meaning:'喜欢学习，总是不觉得厌倦。'},
    {text:'好事多磨',meaning:'美好的事情，常常要经过一些困难才能实现。'},
    {text:'花好月圆',meaning:'花儿盛开，月亮圆满，形容美好团圆的景象。'}
  ]
};
const mascot = '<button class="mascot pet-button" type="button" aria-label="点点小橘，看小猫招手" disabled><span class="kitten-loading" role="status">小橘来啦…</span></button>';
const speakerIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M11 5 6 9H3v6h3l5 4V5Z"/><path d="M15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/></svg>';
function toast(text) { $('#toast').textContent = text; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 3200); }
function speak(text, lang = 'zh-CN') {
  if (!sound) return;
  startSpeech(text,lang,{onError:error=>toast(error.message)});
}
function readProgress() {
  try { const data = JSON.parse(localStorage.getItem('sprout-review') || '{}'); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid progress'); return data; }
  catch (error) { console.warn('Review progress could not be loaded', error); setTimeout(() => toast('无法读取本地进度，本次学习仍可继续，但可能不会保存。'), 200); return {}; }
}
let progress = readProgress();
function saveProgress() {
  try { localStorage.setItem('sprout-review', JSON.stringify(progress)); return true; }
  catch (error) { console.warn('Review progress could not be saved', error); toast('进度未能保存，请检查浏览器存储设置。'); return false; }
}
function top(title, subtitle = '', badge = '') { return `<div class="page-top"><a class="back" href="#home">← 返回</a><div><h1>${title}</h1>${subtitle?`<p>${subtitle}</p>`:''}</div>${badge ? `<span class="page-badge">${badge}</span>` : ''}</div>`; }
function bindSearchClear(form) {
  const input=form.querySelector('input'),button=form.querySelector('.clear-input');
  const refresh=()=>button.hidden=!input.value.length;
  input.addEventListener('input',refresh);
  button.addEventListener('pointerdown',event=>event.preventDefault());
  button.onclick=()=>{
    input.value='';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.focus({preventScroll:true});
  };
  refresh();
  return refresh;
}
function home() {
  const activities = [
    ['chinese','01 · CHINESE CHARACTERS','汉语字典','一笔一画，认识汉字朋友','<span class="preview-pinyin">hǎo</span><span class="preview-character">好</span>'],
    ['english','02 · ENGLISH DICTIONARY','英语词典','查一查，发现单词的秘密','<strong>apple</strong><span class="preview-phonetic">/ˈæp.əl/</span><span>苹果</span>'],
    ['cards','03 · WORD FLASHCARDS','背单词','翻一翻，把新朋友记心里','<strong>book</strong><span>书</span><span class="preview-flip">轻点翻面 ↻</span>']
  ];
  main.innerHTML = `<section class="home-heading"><h1>今天，想探索什么<em>？</em></h1></section><section class="home-grid"><aside class="companion"><div class="speech"><strong>嗨！很高兴见到你 👋</strong></div>${mascot}</aside><nav class="activities" aria-label="学习内容">${activities.map(([id,tag,title,sub,preview])=>`<a class="activity ${id}" href="#${id}"><div class="activity-copy"><span class="tag">${tag}</span><h2>${title}</h2><p>${sub}</p></div><div class="activity-preview preview-${id}" aria-hidden="true">${preview}</div></a>`).join('')}</nav></section>`;
  mountKitten($('.pet-button'), () => {
    $('.speech strong').textContent = '嗨～小橘和你打招呼啦！';
  });
}
async function loadCharacter(character,starter=false) {
  learningController?.abort();
  const version = ++hanLoad; stroke = 0;
  if (writer) { writer.cancelQuiz(); writer.pauseAnimation(); writer = null; }
  document.querySelectorAll('[data-char]').forEach(button => button.classList.toggle('active', button.dataset.char === character));
  $('#han-result').innerHTML = '<section class="panel empty" role="status">🌱 正在准备这个字的笔顺…</section>';
  try {
    const catalog = await getCatalog();
    if (version !== hanLoad) return;
    const entry = catalog.characters[character];
    if (!entry) {
      $('#han-result').innerHTML = `<section class="panel empty" role="status"><h2>「${escapeHTML(character)}」暂未收录</h2><p>当前笔顺字库收录 ${catalog.count.toLocaleString()} 个汉字，但并不包含所有生僻字。</p><p>换一个字试试吧。未收录的字不会显示猜测的笔顺。</p></section>`;
      return;
    }
    const readings = entry.pinyin.length ? entry.pinyin.join(' / ') : '拼音暂未收录';
    $('#han-result').innerHTML = `<section class="panel han-panel"><p class="pinyin">${escapeHTML(readings)}</p>${entry.pinyin.length>1?'<p class="stroke-info">这是多音字，具体读音要结合词语判断。</p>':''}<div class="rice-grid" id="han-canvas"></div><div class="han-controls"><button class="primary" id="animate" disabled>▶ 看笔顺</button><button class="secondary" id="step" disabled>下一笔 →</button><button class="secondary" id="reset-han" disabled>重来</button></div><p class="stroke-info" id="stroke-info" aria-live="polite">正在准备笔顺…</p></section><div class="han-learning"><section class="panel han-words" aria-labelledby="han-words-title"><h2 id="han-words-title">组词</h2><div id="han-words"></div></section><section class="panel han-idioms" aria-labelledby="han-idioms-title"><h2 id="han-idioms-title">成语</h2><div id="han-idioms" class="han-idiom-list"></div></section><div class="han-ai-footer"><p id="han-ai-status" role="status" aria-live="polite"></p><button class="secondary" id="han-ai-retry" type="button" hidden>重试</button></div></div>`;
    $('#han-ai-retry').onclick=()=>loadCharacterLearning(character,version);
    void loadCharacterLearning(character,version,starter);
    if (!window.HanziWriter) throw new Error('Stroke renderer unavailable');
    const response = await fetch(`./data/${encodeURIComponent(character)}.json`);
    if (!response.ok) throw new Error(`Character data: ${response.status}`);
    const strokes = await response.json();
    if (version !== hanLoad) return;
    if (!Array.isArray(strokes.strokes) || strokes.strokes.length !== entry.strokes) throw new Error('Invalid stroke data');
    const theme=getComputedStyle(document.documentElement);
    writer = HanziWriter.create('han-canvas', character, {width:246,height:246,padding:15,strokeColor:theme.getPropertyValue('--accent').trim(),outlineColor:theme.getPropertyValue('--stroke-outline').trim(),highlightColor:theme.getPropertyValue('--accent-dark').trim(),delayBetweenStrokes:400,strokeAnimationSpeed:1,charDataLoader:(_,complete)=>complete(strokes)});
    const count = strokes.strokes.length;
    const info = text => $('#stroke-info').textContent = text;
    info(`共 ${count} 笔 · 点「看笔顺」一起学`);
    ['animate','step','reset-han'].forEach(id => $('#'+id).disabled = false);
    let animating = false;
    function lock(value) { animating = value; ['animate','step','reset-han'].forEach(id => $('#'+id).disabled = value); }
    $('#animate').onclick = async () => { if (animating) return; lock(true); stroke=0; info('仔细看，小橘陪你一笔一画写'); await writer.animateCharacter(); if(version!==hanLoad)return; stroke=count; info(`写完啦！一共 ${count} 笔，你也试试看。`); lock(false); };
    $('#step').onclick = async () => {
      if (animating) return; lock(true);
      if(stroke>=count)stroke=0;
      if(stroke===0)await writer.hideCharacter({duration:0});
      if(version!==hanLoad)return;
      await writer.animateStroke(stroke,{duration:700});
      if(version!==hanLoad)return;
      stroke++; info(`第 ${stroke} / ${count} 笔${stroke===count?' · 写完啦！':''}`); lock(false);
    };
    $('#reset-han').onclick = () => { stroke=0; writer.showCharacter(); info(`共 ${count} 笔 · 重新开始吧`); };
  } catch(error) {
    if(version!==hanLoad)return;
    console.error(error);
    if ($('#stroke-info')) {
      $('#stroke-info').textContent='笔顺加载失败。如果还没看过这个字，请联网后再试；也可以重新选择这个字重试。';
    } else {
      $('#han-result').innerHTML='<section class="panel empty error" role="alert">字库加载失败，请联网后重新查字。</section>';
    }
  }
}
function renderCharacterLearning(data) {
  const textTag=VOICE_FEATURES_ENABLED?'button':'span';
  $('#han-words').innerHTML=data.words.length?`<div class="word-pills">${data.words.map(word=>`<${textTag} class="word-pill" ${VOICE_FEATURES_ENABLED?`data-say="${escapeHTML(word)}"`:''}>${escapeHTML(word)}</${textTag}>`).join('')}</div>`:'<p class="han-empty">不好意思，没有找到，你去翻翻字典吧。</p>';
  $('#han-idioms').innerHTML=data.idioms.length?data.idioms.map(idiom=>`<div class="han-idiom"><${textTag} class="han-idiom-title" ${VOICE_FEATURES_ENABLED?`data-say="${escapeHTML(idiom.text)}"`:''}>${escapeHTML(idiom.text)}</${textTag}><p>${escapeHTML(idiom.meaning)}</p></div>`).join(''):'<p class="han-empty">不好意思，没有找到，你去翻翻成语词典吧。</p>';
  document.querySelectorAll('[data-say]').forEach(button=>button.onclick=()=>speak(button.dataset.say));
}
function resetCharacterLearning(message, retry=false, label='重试') {
  if(!$('#han-ai-status'))return;
  $('#han-words').innerHTML='<p class="han-empty">不好意思，没有找到，你去翻翻字典吧。</p>';
  $('#han-idioms').innerHTML='<p class="han-empty">不好意思，没有找到，你去翻翻成语词典吧。</p>';
  $('#han-ai-status').textContent=message;
  $('#han-ai-status').className='';
  $('.han-ai-footer').hidden=!message && !retry;
  $('#han-ai-retry').hidden=!retry;
  $('#han-ai-retry').textContent=label;
}
async function loadCharacterLearning(character,version,starter=false) {
  learningController?.abort();
  if(starter || !isAzureEnabled()){
    resetCharacterLearning('');
    if(character==='好')renderCharacterLearning(starterCharacterLearning);
    return;
  }
  if(!navigator.onLine){resetCharacterLearning('组词和成语需联网查询。',true);return;}
  const controller=new AbortController();learningController=controller;
  resetCharacterLearning('正在查询…');
  try {
    const data=await explainCharacter(character,{signal:controller.signal});
    if(controller.signal.aborted || version!==hanLoad)return;
    renderCharacterLearning(data);
    $('#han-ai-status').textContent='Azure AI 生成 · 请家长核对';
  } catch(error) {
    if(controller.signal.aborted || version!==hanLoad || error.name==='AbortError')return;
    resetCharacterLearning(error.message,true);
    $('#han-ai-status').className='error';
  }
}
function chinese() {
  main.innerHTML = `<section class="dictionary-toolbar chinese-toolbar">${top('汉语字典')}<form class="search-form" id="han-search"><div class="search-field"><input aria-label="输入要学习的汉字" placeholder="输入汉字或词语" maxlength="48" value="好"><button class="clear-input" type="button" aria-label="清空汉字" hidden><span aria-hidden="true">×</span></button></div><button class="primary" type="submit">查一查</button></form><div id="han-characters"></div><p class="error" id="han-error" role="status"></p></section><div class="dictionary-grid" id="han-result"></div>`;
  bindSearchClear($('#han-search'));
  $('#han-search').onsubmit = event => {
    event.preventDefault();
    const text=$('#han-search input').value.replace(/\s+/gu,'');
    const chars=[...new Set([...text])];
    if(!chars.length){$('#han-error').textContent='先输入一个汉字吧。';return;}
    if(chars.some(c=>!/\p{Script=Han}/u.test(c))){$('#han-error').textContent='请输入汉字或词语，不要包含英文、数字或标点哦。';return;}
    $('#han-error').textContent='';
    $('#han-characters').innerHTML=chars.length>1?`<div class="suggestions"><span>选择一个字学习</span>${chars.map(c=>`<button class="chip" data-char="${escapeHTML(c)}">${escapeHTML(c)}</button>`).join('')}</div>`:'';
    bindCharacters();
    loadCharacter(chars[0]);
  };
  function bindCharacters(){document.querySelectorAll('[data-char]').forEach(button => button.onclick = () => {$('#han-error').textContent='';loadCharacter(button.dataset.char);});}
  loadCharacter('好',true);
}
function english() {
  main.innerHTML=`<section class="dictionary-toolbar english-toolbar">${top('英语词典')}<form class="search-form" id="word-search"><div class="search-field"><input aria-label="输入英语单词" placeholder="输入英语单词" maxlength="48" autocapitalize="none" autocomplete="off" spellcheck="false"><button class="clear-input" type="button" aria-label="清空英语单词" hidden><span aria-hidden="true">×</span></button></div><button class="primary" type="submit">查单词</button></form></section><section class="panel" id="word-result" aria-live="polite"></section>`;
  const refreshClear=bindSearchClear($('#word-search'));
  async function lookup(word) {
    lookupController?.abort();
    const controller = new AbortController();
    lookupController = controller;
    const value=word.toLowerCase().trim();
    $('#word-search input').value=value;
    refreshClear();
    if (!validWord(value)) {
      $('#word-result').innerHTML='<p class="error">请输入一个英文单词，不要包含数字、网址或其他符号。</p>';
      return;
    }
    let data=wordEntry(value);
    if (!data && !isAzureEnabled()) {
      $('#word-result').innerHTML='<p class="error" role="status">请在家长设置连接 Azure 后查询这个单词。</p>';
      return;
    }
    if (!data) {
      $('#word-result').innerHTML='<div class="empty" role="status">📖 小橘正在请 AI 讲解这个单词…</div>';
      try { data=await explainWord(value,{signal:controller.signal}); }
      catch(error) {
        if (controller.signal.aborted || error.name==='AbortError') return;
        $('#word-result').innerHTML=`<p class="error" role="alert">${escapeHTML(error.message)}</p><p class="review-note">本次没有得到结果，未用示例或猜测的释义代替。可重新查询。</p>`;
        return;
      }
      if (controller.signal.aborted) return;
      if (!data) {
        $('#word-result').innerHTML='<div class="empty">🌱<p>AI 未能提供适合儿童的单词讲解。</p><p>可能是拼写问题、不常见或不适龄的词，换一个日常单词试试。</p></div>';
        return;
      }
    }
    const ai=data.source==='azure-ai';
    $('#word-result').innerHTML=`<div class="result-word word-bilingual"><div class="word-heading"><div class="word-title"><h2>${escapeHTML(value)}</h2><button class="audio-button" id="pronounce" type="button" aria-label="听单词发音" ${VOICE_FEATURES_ENABLED?'':'hidden'}>${speakerIcon}</button></div><span class="phonetic">${escapeHTML(data.ipa)}</span></div><p class="definition word-translation">${escapeHTML(data.meaning)}</p></div><div class="example word-example ${VOICE_FEATURES_ENABLED?'':'without-audio'}"><div>${escapeHTML(data.example)}<br><small>${escapeHTML(data.translation)}</small></div><button class="audio-button" id="pronounce-example" type="button" aria-label="听例句发音" ${VOICE_FEATURES_ENABLED?'':'hidden'}>${speakerIcon}</button></div><div class="result-actions"><button class="secondary" id="add-word">${Object.hasOwn(progress,value)?'✓ 已加入单词卡':'＋ 加入单词卡'}</button></div>${ai?'<p class="dictionary-ai-note">AI 生成 · 请家长核对</p>':''}`;
    $('#pronounce').onclick=()=>speak(value,'en-US');
    $('#pronounce-example').onclick=()=>speak(data.example,'en-US');
    $('#add-word').onclick=()=>{
      if(Object.hasOwn(progress,value))return toast('这个单词已经在你的单词卡里啦。');
      progress[value]={due:0,level:0,...(ai?{entry:data}:{})};
      if(saveProgress()){$('#add-word').textContent='✓ 已加入单词卡';toast('已加入单词卡，去「背单词」看看吧！');}
      else delete progress[value];
    };
  }
  $('#word-search').onsubmit=e=>{e.preventDefault();lookup($('#word-search input').value);};
  lookup('apple');
}
function talk() {
  if(!VOICE_FEATURES_ENABLED)return home();
  voiceChat?.dispose();
  voiceChat=mountVoiceChat(main,{isSoundOn:()=>sound});
}
function cards() {
  mountFlashcards(main,{heading:top('背单词'),progress,wordEntry,saveProgress,speak,toast});
}
function route() {
  voiceChat?.dispose();voiceChat=null;
  lookupController?.abort();
  learningController?.abort();
  hanLoad++;
  if(writer){writer.pauseAnimation();writer=null;}
  cancelSpeech();
  let page=location.hash.slice(1)||'home';
  if(page==='talk' && !VOICE_FEATURES_ENABLED){
    page='home';
    history.replaceState(null,'','#home');
  }
  ({home,chinese,english,talk,cards}[page]||home)();window.scrollTo(0,0);
}
$('#sound').hidden=!VOICE_FEATURES_ENABLED;
$('#speech-settings').hidden=!VOICE_FEATURES_ENABLED;
$('#sound').onclick=()=>{sound=!sound;$('#sound').setAttribute('aria-checked',String(sound));$('#sound .switch-state').textContent=sound?'开':'关';voiceChat?.refreshSound();if(!sound)cancelSpeech();};
let settingsError='';
const offlineSettings=mountOfflineSettings($('#azure-dialog'));
const speechSettings=VOICE_FEATURES_ENABLED?mountSpeechSettings($('#azure-dialog'),{toast,pause:()=>{voiceChat?.pause();cancelSpeech();}}):null;
function updateSetupStatus() {
  const details=connectionDetails();
  $('#azure-status').textContent=settingsError;
  $('#azure-status').className='error';
  $('#azure-status').hidden=!settingsError;
  if(settingsError)$('#azure-connection').open=true;
  $('#parent-settings').classList.toggle('azure-active',!!details);
  $('#azure-key').required=!details;
  $('#azure-key').placeholder=details?'留空保留现有密钥':'输入 API 密钥';
}
function restoreSettings() {
  settingsError='';
  try { restoreAzure(); }
  catch(error) { settingsError=error.message;toast(error.message); }
  updateSetupStatus();
}
$('#parent-settings').onclick=()=>{
  voiceChat?.pause();
  cancelSpeech();
  speechSettings?.refresh();
  const details=connectionDetails();
  $('#azure-endpoint').value=details?.endpoint||'';
  $('#azure-deployment').value=details?.deployment||'';
  $('#azure-key').value='';
  $('#azure-connection').open=false;
  updateSetupStatus();
  $('#azure-dialog').showModal();
  void offlineSettings.refresh();
};
$('#close-azure').onclick=()=>{cancelSpeech();$('#azure-dialog').close();};
$('#azure-dialog').addEventListener('close',()=>{
  voiceChat?.pause();
  $('#azure-key').value='';
  speechSettings?.clearKey();
  cancelSpeech();
});
$('#azure-form').onsubmit=event=>{
  event.preventDefault();
  try {
    saveAzure({endpoint:$('#azure-endpoint').value,deployment:$('#azure-deployment').value,key:$('#azure-key').value});
    settingsError='';
    $('#azure-key').value='';
    updateSetupStatus();
    if(location.hash==='#english')english();
    if(location.hash==='#talk')talk();
    if(location.hash==='#chinese'){learningController?.abort();resetCharacterLearning('设置已保存，点击加载组词和成语。',true,'加载');}
    toast('设置已保存');
  } catch(error) {
    settingsError=error.message;
    updateSetupStatus();
  }
};
$('#clear-azure').onclick=()=>{
  lookupController?.abort();
  learningController?.abort();
  settingsError='';
  try { clearAzure(); }
  catch(error) { settingsError=error.message; }
  voiceChat?.pause();
  $('#azure-form').reset();
  updateSetupStatus();
  if(location.hash==='#english')english();
  if(location.hash==='#chinese')resetCharacterLearning('');
  if(!settingsError)toast('设置已清除');
};
window.addEventListener('pagehide',()=>{
  voiceChat?.dispose();voiceChat=null;
  lookupController?.abort();
  learningController?.abort();
  offlineSettings.pause();
  suspendSpeech();
  speechSettings?.clearKey();
  suspendAzure();
  $('#azure-key').value='';
  $('#parent-settings').classList.remove('azure-active');
});
window.addEventListener('pageshow',event=>{
  if(event.persisted){restoreSettings();speechSettings?.restore();if(location.hash==='#english')english();if(location.hash==='#talk')route();if(location.hash==='#chinese')resetCharacterLearning('',isAzureEnabled(),'加载');}
});
restoreSettings();
document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelSpeech();});
window.addEventListener('hashchange',route);route();
if('serviceWorker'in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(error=>{console.warn('Offline cache unavailable',error);toast('离线缓存未启用，当前仍可在线使用。');}));
