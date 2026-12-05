import {WORD_BANKS,VOCABULARY} from './vocabulary.js';
import {validWord} from './azure.js';
import {cancelSpeech} from './speech.js';

const SETTINGS_KEY = 'sprout-word-settings';
const DEFAULTS = {dailyCount:10,spaced:true,bank:'foundation'};
const dayFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'});
export const reviewDay = (now = Date.now()) => dayFormat.format(now);
export const completedWords = (progress,day) => Object.values(progress).filter(record => record?.reviewedDay === day).length;

export function reviewQueue(progress,words,settings,now = Date.now()) {
  const day = reviewDay(now);
  let remaining = Math.max(0,settings.dailyCount-completedWords(progress,day));
  const candidates = [...new Set(words)];
  if (!settings.spaced) candidates.sort((a,b) => (progress[a]?.reviewedAt || 0)-(progress[b]?.reviewedAt || 0));
  return candidates.filter(word => {
    const record = progress[word];
    if (settings.spaced ? Number(record?.due || 0)>now : record?.reviewedDay === day) return false;
    if (record?.reviewedDay === day) return true;
    if (remaining === 0) return false;
    remaining--;
    return true;
  });
}

export function mountFlashcards(root,{heading,progress,wordEntry,saveProgress,speak,toast}) {
  const find = selector => root.querySelector(selector);
  const entry = word => wordEntry(word) || (Object.hasOwn(VOCABULARY,word) ? VOCABULARY[word] : null);
  let settings = {...DEFAULTS};
  try {
    const saved = localStorage.getItem(SETTINGS_KEY);
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (!parsed || ![10,20,30].includes(parsed.dailyCount) || typeof parsed.spaced !== 'boolean' ||
          !['foundation','primary','all','mine'].includes(parsed.bank)) throw new Error('Invalid word settings');
      settings = parsed;
    }
  } catch(error) {
    console.warn('Word settings could not be loaded',error);
    toast('无法读取单词设置，本次使用默认设置。请打开「单词设置」重新保存。');
  }
  root.innerHTML = `<div class="cards-toolbar">${heading}<button class="secondary" id="open-word-settings" type="button">单词设置</button></div><div class="flash-layout" id="flash-content"></div>
    <dialog class="word-settings" id="word-settings-dialog" aria-labelledby="word-settings-title">
      <button class="dialog-close" id="close-word-settings" type="button" aria-label="关闭单词设置">×</button><h2 id="word-settings-title">单词设置</h2>
      <form id="word-settings-form"><label for="daily-word-count">每天背诵单词数目</label><select id="daily-word-count">${[10,20,30].map(count=>`<option value="${count}">${count} 个</option>`).join('')}</select>
      <label class="spaced-setting" for="spaced-review"><span>间隔复习</span><input id="spaced-review" type="checkbox" role="switch"></label>
      <label for="word-bank">新词词库</label><select id="word-bank">${WORD_BANKS.map(bank=>`<option value="${bank.id}">${bank.name} · ${bank.entries.length} 词</option>`).join('')}<option value="all">全部基础词库 · ${Object.keys(VOCABULARY).length} 词</option><option value="mine">仅已有单词卡</option></select>
      <p class="error" id="word-settings-status" role="status" hidden></p><div class="result-actions"><button class="primary" type="submit">保存设置</button><button class="secondary" id="cancel-word-settings" type="button">取消</button></div></form>
    </dialog>`;
  const dialog = find('#word-settings-dialog');
  find('#open-word-settings').onclick = () => {
    cancelSpeech();
    find('#daily-word-count').value = String(settings.dailyCount);
    find('#spaced-review').checked = settings.spaced;
    find('#word-bank').value = settings.bank;
    find('#word-settings-status').hidden = true;
    dialog.showModal();
  };
  find('#close-word-settings').onclick = find('#cancel-word-settings').onclick = () => dialog.close();
  find('#word-settings-form').onsubmit = event => {
    event.preventDefault();
    const next = {dailyCount:Number(find('#daily-word-count').value),spaced:find('#spaced-review').checked,bank:find('#word-bank').value};
    try { localStorage.setItem(SETTINGS_KEY,JSON.stringify(next)); }
    catch(error) {
      console.warn('Word settings could not be saved',error);
      find('#word-settings-status').textContent = '设置未能保存，请检查浏览器存储权限和剩余空间后重试。';
      find('#word-settings-status').hidden = false;
      return;
    }
    settings = next; dialog.close(); show();
  };
  function show() {
    const bank = WORD_BANKS.filter(bank => settings.bank === 'all' || bank.id === settings.bank).flatMap(bank => bank.entries.map(([word])=>word.toLowerCase()));
    const words = [...Object.keys(progress),...bank].filter(word => validWord(word) && entry(word));
    const queue = reviewQueue(progress,words,settings);
    const done = completedWords(progress,reviewDay());
    if (!queue.length) {
      find('#flash-content').innerHTML = `<section class="panel"><h2>${done>=settings.dailyCount?'今天的小任务完成啦！':'现在没有到期的单词'}</h2><a class="primary" href="#english">去发现新单词 →</a></section>`;
      return;
    }
    const word = queue[0], data = entry(word), label = data.word || word;
    let flipped = false;
    find('#flash-content').innerHTML = `<div class="review-status"><span>今天的单词 · ${Math.min(done+1,settings.dailyCount)} / ${settings.dailyCount}</span></div>${data.source==='azure-ai'?'<p class="demo-note">AI 生成词条 · 请家长核对</p>':''}<div class="progress-track"><span style="transform:scaleX(${Math.min(done/settings.dailyCount,1)})"></span></div><button class="flashcard" id="flip" type="button" aria-label="翻转单词卡，查看释义"></button><div class="ratings"><button class="again" data-rating="again" disabled>🌧 还不认识</button><button class="hard" data-rating="hard" disabled>⛅ 有点模糊</button><button class="good" data-rating="good" disabled>☀️ 我认识啦</button></div>`;
    const card = find('#flip');
    function renderCard() {
      card.replaceChildren();
      const title = document.createElement('strong');
      title.textContent = flipped ? data.meaning : label;
      const detail = document.createElement('span');
      detail.textContent = flipped ? data.example : data.ipa;
      detail.className = flipped ? 'card-example' : 'phonetic';
      detail.lang = 'en-US';
      const hint = document.createElement('span');
      hint.className = 'flip-hint';
      hint.textContent = flipped ? '再点一次，回到单词 ↻' : '轻点卡片看答案 ↻';
      card.append(title,detail,hint);
    }
    renderCard();
    card.onclick = () => {
      flipped = !flipped; renderCard();
      root.querySelectorAll('[data-rating]').forEach(button => { button.disabled = false; });
      if (flipped) speak(label,'en-US');
    };
    root.querySelectorAll('[data-rating]').forEach(button => button.onclick = () => {
      const now = Date.now(), day = reviewDay(now), old = progress[word];
      if (completedWords(progress,day)>=settings.dailyCount && old?.reviewedDay!==day) { show(); return; }
      const level = button.dataset.rating==='good' ? Math.min((Number(old?.level)||0)+1,5) : 0;
      const delay = button.dataset.rating==='again' ? 60000 : button.dataset.rating==='hard' ? 600000 : [1,3,7,14,30][level-1]*86400000;
      progress[word] = {...old,level,due:now+delay,reviewedDay:day,reviewedAt:now};
      if (!saveProgress()) {
        if (old === undefined) delete progress[word]; else progress[word] = old;
        return;
      }
      show();
    });
  }
  show();
}
