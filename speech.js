const KEY = 'sprout-speech-settings';
export const SPEECH_REGIONS = ['canadaeast','canadacentral','eastasia','southeastasia','eastus','eastus2','westus','westus2','westus3','westeurope','northeurope','uksouth','japaneast','australiaeast','centralindia','swedencentral'];
let settings = null;
let stopPlayback;
const escapeXML = text => text.replace(/[&<>"']/g,character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[character]));

function validate(config) {
  if (!config || !SPEECH_REGIONS.includes(config.region) || typeof config.key !== 'string' ||
      !config.key.trim() || /[\s\u0000-\u001f\u007f]/.test(config.key.trim()) || config.key.length>512 ||
      typeof config.enabled !== 'boolean') throw new Error('请填写 Speech 资源区域和有效密钥。');
  return {region:config.region,key:config.key.trim(),enabled:config.enabled};
}
export const speechDetails = () => settings ? {region:settings.region,enabled:settings.enabled} : null;
export function speechInputSettings() {
  if (!settings?.enabled) throw new Error('请先在家长设置中保存并开启 Azure 语音。');
  return {region:settings.region,key:settings.key};
}
export function cancelSpeech() {
  stopPlayback?.();
  stopPlayback = null;
  if ('speechSynthesis' in window) window.speechSynthesis.cancel();
}
export function restoreSpeech() {
  settings = null;
  let raw;
  try { raw = localStorage.getItem(KEY); }
  catch { throw new Error('无法读取女生童声设置，请检查浏览器存储权限。'); }
  if (raw === null) return;
  try { settings = validate(JSON.parse(raw)); }
  catch { throw new Error('女生童声设置已损坏，请重新保存或清除。'); }
}
export function saveSpeech(config) {
  const next = validate({...config,key:config.key || settings?.key || ''});
  try { localStorage.setItem(KEY,JSON.stringify(next)); }
  catch { throw new Error('女生童声设置未能保存，原设置未更改。'); }
  cancelSpeech();
  settings = next;
}
export function clearSpeech() {
  cancelSpeech(); settings = null;
  try { localStorage.removeItem(KEY); }
  catch { throw new Error('童声已停用，但本机密钥未能删除，请清除此网站的数据。'); }
}
export function suspendSpeech() { cancelSpeech(); settings = null; }

export function startSpeech(text,lang,{onStart=()=>{},onEnd=()=>{},onError=()=>{}}={}) {
  cancelSpeech();
  let stopped = false, audio, speech, url, timer;
  const controller = new AbortController();
  const stop = () => {
    stopped = true; clearTimeout(timer); controller.abort();
    if (audio) { audio.onended = audio.onerror = null; audio.pause(); audio.removeAttribute('src'); audio.load(); }
    if (speech) { speech.onstart = speech.onend = speech.onerror = null; window.speechSynthesis.cancel(); }
    if (url) { URL.revokeObjectURL(url); url = null; }
    if (stopPlayback === stop) stopPlayback = null;
  };
  const finish = error => {
    if (stopped) return;
    stop();
    if (error) onError(error); else onEnd();
  };
  stopPlayback = stop;
  timer = setTimeout(()=>finish(new Error('朗读超时，请检查网络或设备语音设置后重试。')),90000);
  if (!settings?.enabled) {
    if (!('speechSynthesis' in window)) { queueMicrotask(()=>finish(new Error('当前设备不支持朗读。'))); return stop; }
    speech = new SpeechSynthesisUtterance(text);
    speech.lang = lang; speech.rate = .85;
    speech.onstart = () => { if (!stopped) onStart(); };
    speech.onend = () => finish();
    speech.onerror = () => finish(new Error('设备朗读未成功，请检查设备音量或语音设置。'));
    try { window.speechSynthesis.speak(speech); }
    catch { queueMicrotask(()=>finish(new Error('无法开启设备朗读，请重试。'))); }
    return stop;
  }
  const target = {...settings};
  void (async()=>{
    try {
      if (typeof text !== 'string' || !text.trim() || text.length>4000) throw new Error('朗读文字为空或过长，请分段重试。');
      const locale = lang.startsWith('en') ? 'en-US' : 'zh-CN';
      const voice = 'zh-CN-XiaoyouMultilingualNeural';
      const response = await fetch(`https://${target.region}.tts.speech.microsoft.com/cognitiveservices/v1`,{
        method:'POST',mode:'cors',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',
        signal:controller.signal,
        headers:{'Content-Type':'application/ssml+xml','Ocp-Apim-Subscription-Key':target.key,'X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3'},
        body:`<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN"><voice name="${voice}"><lang xml:lang="${locale}"><prosody rate="-15%">${escapeXML(text)}</prosody></lang></voice></speak>`
      });
      if (!response.ok) {
        const hints = {400:'童声或朗读请求不可用。',401:'请确认密钥属于支持 Speech 的资源，且区域一致。',403:'请检查 Speech 权限或资源网络限制。',404:'请确认 Speech 资源和区域。',429:'语音额度不足或请求过多，请稍后重试。'};
        throw new Error(`Azure Speech 返回 ${response.status}：${hints[response.status] || '服务暂时不可用，请稍后重试。'}`);
      }
      const blob = await response.blob();
      if (stopped) return;
      if (!blob.size || !blob.type.startsWith('audio/')) throw new Error('Azure Speech 未返回有效音频，请重试。');
      url = URL.createObjectURL(blob);
      audio = new Audio(url);
      audio.onended = () => finish();
      audio.onerror = () => finish(new Error('童声音频无法播放，请检查设备音量或浏览器音频支持。'));
      try { await audio.play(); }
      catch { throw new Error('童声播放被浏览器阻止，请点击发音按钮重试，并检查音量设置。'); }
      if (!stopped) onStart();
    } catch(error) {
      if (stopped) return;
      finish(error instanceof TypeError ? new Error('童声服务连接失败，请检查网络或跨域限制；未改用其他声音。') : error);
    }
  })();
  return stop;
}

export function mountSpeechSettings(root,{toast,pause}) {
  const find = selector => root.querySelector(selector);
  const details = find('#speech-settings'), status = find('#speech-status');
  find('#speech-region').innerHTML = '<option value="">请选择资源区域</option>'+SPEECH_REGIONS.map(region=>`<option value="${region}">${region}</option>`).join('');
  let restorationError = '';
  function restore() {
    try { restoreSpeech(); restorationError = ''; }
    catch(error) { restorationError = error.message; toast(error.message); }
  }
  function refresh() {
    const current = speechDetails();
    find('#speech-region').value = current?.region || '';
    find('#speech-key').value = '';
    find('#speech-key').required = !current;
    find('#speech-key').placeholder = current ? '留空保留现有密钥' : 'Speech 资源密钥';
    find('#speech-enabled').checked = current?.enabled ?? true;
    status.textContent = restorationError;
    status.hidden = !restorationError;
    details.open = !!restorationError;
  }
  function error(message) { status.textContent = message; status.hidden = false; details.open = true; }
  find('#speech-form').onsubmit = event => {
    event.preventDefault(); pause();
    try {
      saveSpeech({region:find('#speech-region').value,key:find('#speech-key').value,enabled:find('#speech-enabled').checked});
      restorationError = ''; refresh(); details.open = true; toast('女生童声设置已保存');
    } catch(failure) { error(failure.message); }
  };
  find('#clear-speech').onclick = () => {
    pause();
    try { clearSpeech(); restorationError = ''; refresh(); details.open = true; toast('童声设置已清除，使用设备朗读'); }
    catch(failure) { error(failure.message); }
  };
  find('#try-speech-zh').onclick = () => preview('你好，我是小橘。我们一起慢慢想一想吧。','zh-CN');
  find('#try-speech-en').onclick = () => preview('Hello! I am Kitty. Let us learn together.','en-US');
  function preview(text,lang) {
    pause();
    if (!speechDetails()?.enabled) { error('请先保存并开启女生童声，再试听。'); return; }
    status.hidden = false; status.textContent = '正在准备童声…';
    startSpeech(text,lang,{onStart:()=>{status.textContent='正在试听…';},onEnd:()=>{status.textContent='试听完成';},onError:failure=>error(failure.message)});
  }
  restore();
  return {refresh,restore,clearKey(){find('#speech-key').value='';}};
}
