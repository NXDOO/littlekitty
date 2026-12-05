const PACK_CACHE='sprout-stroke-packs-v1';
const VERSION='hanzi-writer-data@2.0.1';

async function verified(response,pack) {
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==pack.bytes)return false;
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  return hash===pack.sha256;
}

export function mountOfflineSettings(root) {
  const find=selector=>root.querySelector(selector);
  const download=find('#download-offline'),cancel=find('#cancel-offline'),clear=find('#clear-offline');
  const status=find('#offline-status'),summary=find('#offline-summary'),progress=find('#offline-progress');
  const supported=window.isSecureContext && 'caches' in window && 'serviceWorker' in navigator && !!window.crypto?.subtle;
  let manifestPromise,manifest,controller,busy=false,revision=0;
  let cached=new Set();
  function message(text,error=false) {status.textContent=text;status.className=error?'error':'';}
  function render() {
    const count=manifest?manifest.packs.filter(pack=>cached.has(pack.file)).reduce((sum,pack)=>sum+pack.count,0):0;
    const complete=manifest && count===manifest.count;
    if(manifest)summary.textContent=`${manifest.count.toLocaleString()} 个汉字 · 约 ${(manifest.bytes/1048576).toFixed(1)} MB · 已下载 ${count.toLocaleString()} 个`;
    progress.hidden=!manifest || count===0 && !busy;
    progress.max=manifest?.count||1;progress.value=count;
    download.disabled=!supported || busy || !!complete;
    download.textContent=complete?'已下载':cached.size?'继续下载':'下载到本机';
    cancel.hidden=!controller;
    clear.disabled=busy || !cached.size;
  }
  async function getManifest() {
    if(!manifestPromise)manifestPromise=(async()=>{
      const response=await fetch('./data/offline.json');
      if(!response.ok)throw new Error('离线字库目录加载失败，请联网后重试。');
      const data=await response.json();
      if(data?.version!==VERSION || !Number.isInteger(data.count) || data.count<1 || !Array.isArray(data.packs) ||
        !data.packs.length || !data.packs.every(pack=>/^\d{3}\.json$/.test(pack.file) && Number.isInteger(pack.count) && pack.count>0 && Number.isInteger(pack.bytes) && pack.bytes>0 && /^[a-f0-9]{64}$/.test(pack.sha256)) ||
        new Set(data.packs.map(pack=>pack.file)).size!==data.packs.length ||
        data.packs.reduce((sum,pack)=>sum+pack.count,0)!==data.count || data.packs.reduce((sum,pack)=>sum+pack.bytes,0)!==data.bytes) {
        throw new Error('离线字库目录格式不正确，请更新页面后重试。');
      }
      return data;
    })().catch(error=>{manifestPromise=null;throw error;});
    return manifestPromise;
  }
  const url=pack=>new URL(`./data/packs/${pack.file}`,document.baseURI).href;
  async function inspect(cache,data) {
    const found=new Set();
    let damaged=false;
    for(const pack of data.packs) {
      const response=await cache.match(url(pack));
      if(!response)continue;
      if(await verified(response,pack))found.add(pack.file);
      else {await cache.delete(url(pack));damaged=true;}
    }
    return {found,damaged};
  }
  async function refresh() {
    if(busy)return;
    if(!supported){message('请在支持离线存储的 iPad Safari 中打开 HTTPS 网站后下载。',true);render();return;}
    const version=++revision;
    message('正在检查离线字库…');
    try {
      const data=await getManifest();
      const result=await inspect(await caches.open(PACK_CACHE),data);
      if(version!==revision || busy)return;
      manifest=data;cached=result.found;
      message(result.damaged?'部分离线字库损坏，请继续下载补齐。':cached.size===data.packs.length?'完整笔顺已保存在本机。':cached.size?'已下载的部分会保留，可继续下载。':'');
    } catch(error) {
      if(version===revision)message(error.message,true);
    }
    render();
  }
  async function fetchPack(pack,signal) {
    const request=new AbortController();
    const abort=()=>request.abort();
    signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();
    let timedOut=false;
    const timeout=setTimeout(()=>{timedOut=true;request.abort();},60000);
    try {
      const response=await fetch(url(pack),{signal:request.signal,cache:'no-store'});
      if(!response.ok)throw new Error('离线字库下载失败，请检查网络后继续下载。');
      if(!await verified(response.clone(),pack))throw new Error('下载内容校验失败，请重试。');
      return response;
    } catch(error) {
      if(timedOut)throw new Error('字库下载超时，请检查网络后继续下载。');
      if(error instanceof TypeError)throw new Error('无法下载字库，请检查网络和 iPad 网站存储权限。');
      throw error;
    } finally {clearTimeout(timeout);signal.removeEventListener('abort',abort);}
  }
  download.onclick=async()=>{
    if(busy || !supported)return;
    busy=true;revision++;
    const active=new AbortController();controller=active;
    render();message('正在准备下载…');
    let failed;
    try {
      manifest=await getManifest();
      let timer;
      try {
        await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('离线服务未启用，请刷新页面后重试。')),12000);})]);
      } finally {clearTimeout(timer);}
      const cache=await caches.open(PACK_CACHE);
      const result=await inspect(cache,manifest);
      cached=result.found;render();
      const remaining=manifest.packs.filter(pack=>!cached.has(pack.file));
      let next=0;
      const worker=async()=>{
        while(next<remaining.length && !active.signal.aborted) {
          const pack=remaining[next++];
          try {
            const response=await fetchPack(pack,active.signal);
            if(active.signal.aborted)return;
            await cache.put(url(pack),response);
            cached.add(pack.file);render();
            message('正在下载，请保持页面打开…');
          } catch(error) {
            if(error.name!=='AbortError' && !failed)failed=error;
            active.abort();
          }
        }
      };
      await Promise.all(Array.from({length:3},worker));
      if(failed)throw failed;
      message(active.signal.aborted?'下载已暂停，已下载的部分已保留。':'下载完成，可在本机离线查看全部汉字笔顺。');
    } catch(error) {
      message(error.name==='QuotaExceededError'?'本机存储空间不足，请释放空间后继续。已下载部分保留。':error.message,true);
    } finally {
      busy=false;controller=null;render();
    }
  };
  function pause() {if(controller){controller.abort();message('正在暂停，保留已下载的部分…');}}
  cancel.onclick=pause;
  clear.onclick=async()=>{
    if(busy)return;
    busy=true;revision++;render();
    try {
      await caches.delete(PACK_CACHE);
      cached=new Set();
      message('整库下载已删除，看过的字仍可能在按需缓存中。');
    } catch {message('离线字库删除失败，请在浏览器中检查网站存储权限。',true);}
    finally {busy=false;render();}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();});
  render();
  return {refresh,pause};
}
