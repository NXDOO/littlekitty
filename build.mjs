import {mkdir,copyFile,cp,rm,readFile,readdir,writeFile} from 'node:fs/promises';
import sharp from 'sharp';
import {polyphonic} from 'pinyin-pro';
import {createHash} from 'node:crypto';
import {WORD_BANKS,VOCABULARY} from './vocabulary.js';
const vocabularyWords = new Set();
for(const bank of WORD_BANKS)for(const [word,ipa,meaning,example,translation] of bank.entries) {
  const key=word.toLowerCase();
  if(!/^[a-z]+$/.test(key) || vocabularyWords.has(key) ||
      ![ipa,meaning,example,translation].every(value=>typeof value==='string' && value.trim()) ||
      !ipa.startsWith('/') || !ipa.endsWith('/') || !/\p{Script=Han}/u.test(meaning) || !/\p{Script=Han}/u.test(translation)) {
    throw new Error(`Invalid or duplicate vocabulary entry: ${word}`);
  }
  vocabularyWords.add(key);
}
if(vocabularyWords.size!==Object.keys(VOCABULARY).length)throw new Error('Vocabulary index does not match word banks');
const artwork=await readFile('assets/kitten-idle.svg','utf8');
const definitions=artwork.match(/<defs>[\s\S]*?<\/defs>/)?.[0];
const headStart=artwork.indexOf('<g id="head">');
const head=artwork.slice(headStart,artwork.lastIndexOf('</g>')).trim();
if(!definitions || headStart<0 || !head.endsWith('</g>'))throw new Error('Kitten icon source is missing its head or definitions');
await writeFile('icon.svg',`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="#fcf3f4"/><svg x="32" y="48" width="448" height="416" viewBox="22 -4 312 272">${definitions}${head}</svg></svg>\n`);
for(const size of [192,512]) await sharp('icon.svg').resize(size,size).png().toFile(`icon-${size}.png`);
await sharp('icon.svg').resize(180,180).png().toFile('apple-touch-icon-kitty.png');
const files=['index.html','style.css','app.js','azure.js','speech.js','speech-input.js','voice-chat.js','chat-history.js','flashcards.js','vocabulary.js','kitten.js','offline.js','manifest.webmanifest','icon.svg','icon-192.png','icon-512.png','apple-touch-icon-kitty.png','sw.js'];
await rm('dist',{recursive:true,force:true});
await mkdir('dist',{recursive:true});
for(const file of files)await copyFile(file,`dist/${file}`);
await cp('vendor','dist/vendor',{recursive:true});
await cp('assets','dist/assets',{recursive:true});
await copyFile('node_modules/microsoft-cognitiveservices-speech-sdk/distrib/browser/microsoft.cognitiveservices.speech.sdk.bundle-min.js','dist/vendor/speech-sdk.js');
await copyFile('node_modules/microsoft-cognitiveservices-speech-sdk/LICENSE','dist/vendor/SPEECH-SDK-LICENSE');
await mkdir('dist/data');
await mkdir('dist/data/packs');
const source='node_modules/hanzi-writer-data';
const characters={};
const packs=[];
let batch={};
async function savePack() {
  const file=String(packs.length).padStart(3,'0')+'.json';
  const content=JSON.stringify({characters:batch});
  await writeFile(`dist/data/packs/${file}`,content);
  packs.push({file,count:Object.keys(batch).length,bytes:Buffer.byteLength(content),sha256:createHash('sha256').update(content).digest('hex')});
  batch={};
}
for(const file of (await readdir(source)).sort()){
  if(!file.endsWith('.json'))continue;
  const c=file.slice(0,-5);
  if([...c].length!==1)continue;
  const data=JSON.parse(await readFile(`${source}/${file}`,'utf8'));
  if(!Array.isArray(data.strokes)||!data.strokes.length||data.medians?.length!==data.strokes.length){
    throw new Error(`Invalid stroke data: ${c}`);
  }
  const readings=[...new Set(polyphonic(c,{type:'array'})[0])].filter(reading=>reading!==c);
  characters[c]={pinyin:readings,strokes:data.strokes.length,pack:String(packs.length).padStart(3,'0')+'.json'};
  batch[c]=data;
  await copyFile(`${source}/${file}`,`dist/data/${file}`);
  if(Object.keys(batch).length===100)await savePack();
}
if(Object.keys(batch).length)await savePack();
await writeFile('dist/data/index.json',JSON.stringify({version:'hanzi-writer-data@2.0.1',count:Object.keys(characters).length,characters}));
await writeFile('dist/data/offline.json',JSON.stringify({version:'hanzi-writer-data@2.0.1',count:Object.keys(characters).length,bytes:packs.reduce((sum,pack)=>sum+pack.bytes,0),packs}));
await copyFile(`${source}/ARPHICPL.TXT`,'dist/vendor/ARPHIC-PUBLIC-LICENSE.txt');
await copyFile('node_modules/pinyin-pro/LICENSE','dist/vendor/PINYIN-PRO-LICENSE');
console.log(`Static app built with ${Object.keys(characters).length} validated characters.`);
