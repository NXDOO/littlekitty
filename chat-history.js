const DATABASE = 'sprout-chat-history';
const STORE = 'turns';
const USAGE_STORE = 'usage';
const dayFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
let opening;

function openDatabase() {
  if (!opening) opening = new Promise((resolve,reject) => {
    const request = indexedDB.open(DATABASE,2);
    let blocked = false;
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE)) database.createObjectStore(STORE,{keyPath:'id',autoIncrement:true});
      if (!database.objectStoreNames.contains(USAGE_STORE)) database.createObjectStore(USAGE_STORE);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      blocked = true;
      reject(new Error('请关闭其他小橘学伴页面后重试。'));
    };
    request.onsuccess = () => {
      const database = request.result;
      if (blocked) { database.close(); return; }
      database.onversionchange = () => { database.close(); opening = null; };
      database.onclose = () => { opening = null; };
      resolve(database);
    };
  }).catch(error => { opening = null; throw error; });
  return opening;
}

async function transaction(mode,action,storeName = STORE) {
  try {
    const database = await openDatabase();
    return await new Promise((resolve,reject) => {
      const tx = database.transaction(storeName,mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('存储操作已中止。'));
      try { action(tx.objectStore(storeName),value => { result = value; }); }
      catch(error) { tx.abort(); reject(error); }
    });
  } catch(error) {
    const message = storeName === USAGE_STORE
      ? '无法保存每日使用次数，本轮没有发送。请让家长检查浏览器存储权限和可用空间。'
      : error.name === 'QuotaExceededError'
      ? '本机空间不足，文字记录未保存。请让家长检查浏览器可用空间后重试。'
      : '本地记录操作失败，请检查浏览器存储权限和可用空间后重试。';
    throw new Error(message,{cause:error});
  }
}

async function reserveRequest(key) {
  // Read/write transactions serialize the daily reservation across tabs.
  const outcome = await transaction('readwrite',(store,done) => {
    store.get(key).onsuccess = event => {
      const previous = event.target.result;
      if (previous !== undefined && (!previous || typeof previous.day !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}$/.test(previous.day) || !Number.isInteger(previous.count) ||
          previous.count < 0 || previous.count > 500)) {
        done('invalid');
        return;
      }
      const day = dayFormat.format(Date.now());
      const count = previous?.day === day ? previous.count : 0;
      if (count >= 500) { done('limited'); return; }
      store.put({day,count:count+1},key);
      done('reserved');
    };
  },USAGE_STORE);
  if (outcome === 'invalid') throw new Error('每日使用记录已损坏，本轮没有发送。请让家长检查本机数据。');
  if (outcome === 'limited') throw new Error(key==='daily'
    ? '今天已经聊了 500 次啦，先休息一下，明天再来。'
    : '今天已经开启语音 500 次啦，先休息一下，明天再来。');
}
export const reserveChatRequest = () => reserveRequest('daily');
export const reserveSpeechRequest = () => reserveRequest('speech-daily');

export function saveTranscript(mode,transcript) {
  return transaction('readwrite',(store,done) => {
    store.add({mode,transcript,reply:'',translation:'',createdAt:Date.now()}).onsuccess = event => done(event.target.result);
  });
}

export function saveReply(id,answer) {
  return transaction('readwrite',store => {
    store.get(id).onsuccess = event => {
      const turn = event.target.result;
      // A late reply must not recreate a record the parent deleted.
      if (turn) store.put({...turn,reply:answer.reply,translation:answer.translation});
    };
  });
}

export function listChatHistory(before) {
  return transaction('readonly',(store,done) => {
    const entries = [];
    let total = 0;
    store.count().onsuccess = event => { total = event.target.result; };
    store.openCursor(before ? IDBKeyRange.upperBound(before,true) : null,'prev').onsuccess = event => {
      const cursor = event.target.result;
      if (cursor && entries.length < 21) {
        entries.push(cursor.value);
        cursor.continue();
      } else done({entries:entries.slice(0,20),more:entries.length>20,total});
    };
  });
}

export function deleteChatHistory(id) {
  return transaction('readwrite',store => { if (id === undefined) store.clear(); else store.delete(id); });
}

