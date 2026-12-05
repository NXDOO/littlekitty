import {speechInputSettings} from './speech.js';

let loading;
async function loadSDK() {
  if (window.SpeechSDK) return window.SpeechSDK;
  if (!loading) loading = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/speech-sdk.js',import.meta.url).href;
    script.onload = () => {
      script.remove();
      if (window.SpeechSDK) resolve(window.SpeechSDK);
      else reject(new Error('Azure 语音组件未能启动，请重新加载页面。'));
    };
    script.onerror = () => {
      script.remove();
      reject(new Error('Azure 语音组件加载失败，请联网后重新加载页面。'));
    };
    document.head.append(script);
  }).catch(error => { loading = null; throw error; });
  return loading;
}

export async function createAzureRecognition(lang,signal) {
  const sdk = await loadSDK();
  signal.throwIfAborted();
  const target = speechInputSettings();
  const stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
  if (signal.aborted) {
    stream.getTracks().forEach(track => track.stop());
    signal.throwIfAborted();
  }
  let recognizer,audioConfig,closed = false,finishing = false;
  const session = {onstart:null,onresult:null,onend:null,onerror:null,start,stop,abort:dispose};
  function dispose() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort',dispose);
    stream.getTracks().forEach(track => track.stop());
    if (recognizer) {
      recognizer.recognizing=recognizer.recognized=recognizer.canceled=recognizer.sessionStarted=recognizer.sessionStopped=undefined;
      try { recognizer.close(); }
      catch(error) { console.warn('Azure recognizer cleanup failed',error); }
    } else audioConfig?.close();
  }
  function complete() {
    if (closed) return;
    dispose();
    session.onend?.();
  }
  function fail(error) {
    if (closed) return;
    dispose();
    session.onerror?.({error});
  }
  function result(text,final) {
    if (closed || !text?.trim()) return;
    const item = [{transcript:text}];
    item.isFinal = final;
    session.onresult?.({resultIndex:0,results:[item]});
  }
  function start() {
    if (closed) return;
    recognizer.startContinuousRecognitionAsync(undefined,error => {
      fail(/notallowed|permission/i.test(String(error)) ? 'not-allowed' : 'azure-network');
    });
  }
  function stop() {
    if (closed || finishing) return;
    finishing = true;
    recognizer.stopContinuousRecognitionAsync(complete,() => fail('azure-network'));
  }
  try {
    sdk.SpeechRecognizer.enableTelemetry(false);
    const config = sdk.SpeechConfig.fromSubscription(target.key,target.region);
    config.speechRecognitionLanguage = lang;
    config.setProperty(sdk.PropertyId.SpeechServiceConnection_InitialSilenceTimeoutMs,'8000');
    config.setProperty(sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs,'5000');
    audioConfig = sdk.AudioConfig.fromStreamInput(stream);
    recognizer = new sdk.SpeechRecognizer(config,audioConfig);
    recognizer.sessionStarted = () => { if (!closed) session.onstart?.(); };
    recognizer.sessionStopped = complete;
    recognizer.recognizing = (_,event) => result(event.result.text,false);
    recognizer.recognized = (_,event) => {
      if (closed) return;
      if (event.result.reason === sdk.ResultReason.RecognizedSpeech) {
        result(event.result.text,true);
        complete();
      } else if (event.result.reason === sdk.ResultReason.NoMatch) complete();
    };
    recognizer.canceled = (_,event) => {
      if (event.reason === sdk.CancellationReason.EndOfStream) { complete(); return; }
      const errors = sdk.CancellationErrorCode;
      fail(event.errorCode === errors.AuthenticationFailure ? 'azure-auth'
        : event.errorCode === errors.TooManyRequests ? 'azure-limit'
        : event.errorCode === errors.BadRequest ? 'azure-request' : 'azure-network');
    };
    signal.addEventListener('abort',dispose,{once:true});
    return session;
  } catch(error) {
    dispose();
    throw error;
  }
}
