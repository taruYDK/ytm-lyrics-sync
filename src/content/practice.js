// Per-track display and fullscreen controls. Original timed rows remain authoritative.
const PRACTICE_KEY = 'ytmlsTrackDisplayV280';
let practiceData = {}, practiceGlobal = {fontSize:32,readingJapanese:true,readingEnglish:true};
let practiceLocalReady=false, practiceSyncReady=false;
const practiceLoadErrors={}, practiceSettingsLoads={};
let practiceTrack = '', practiceExtrasGeneration = 0;
let practiceFullscreen = null, practiceFullSignature = '', practiceFullIndex = -1;
const practiceRomajiCache = new Map();
function practiceVideoId() { return String(getAuthoritativeVideoId() || ''); }
function practiceEntry(id=practiceVideoId()) { return practiceData[id] || {}; }
// Settings chosen but not saved yet (shown at once; the save follows).
const practicePendingSettings={};
function practicePrefs() {
 const id=practiceVideoId();
 const prefs={...practiceGlobal,...(practiceEntry(id).settings||{}),...(practicePendingSettings[id]||{})};
 // Global OFF suppresses readings without discarding the per-track preference.
 for(const key of ['readingJapanese','readingEnglish'])prefs[key]=practiceGlobal[key]!==false&&prefs[key]!==false;
 return prefs;
}
function practiceCurrent(id,lines=STATE.lines) { return Boolean(id && id===practiceVideoId() && id===STATE.displayedVideoId && lines===STATE.lines && STATE.enabled); }
// Only the fields this version uses, in the shape the storage check accepts. Entries saved by older
// versions can hold other fields; writing them back made the whole save fail for that song.
const PRACTICE_SETTING_TYPES={fontSize:'number',readingJapanese:'boolean',readingEnglish:'boolean',showTranslation:'boolean',showRomaji:'boolean'};
function cleanPracticeEntry(entry) {
 const settings={};
 for(const [key,value] of Object.entries((entry&&typeof entry.settings==='object'&&entry.settings)||{})){
  const type=PRACTICE_SETTING_TYPES[key];
  if(type==='number'&&Number.isFinite(value)&&value>=10&&value<=100)settings[key]=value;
  else if(type==='boolean'&&typeof value==='boolean')settings[key]=value;
 }
 return {
  title:String((entry&&entry.title)||STATE.lastDisplayedTitle||''),
  artist:String((entry&&entry.artist)||STATE.lastDisplayedArtist||''),
  settings,
  updatedAt:Date.now(),
 };
}
async function savePracticeEntry(id,entry) {
 if(!id)throw Error('曲を読み込んでください');
 const data=await sendUserDataMutation({action:'entry',key:PRACTICE_KEY,videoId:id,entry:cleanPracticeEntry(entry)});
 practiceData=data[PRACTICE_KEY]||practiceData;
 if(id===practiceVideoId()) { applyPracticePrefs();void refreshPracticeExtras(); }
}
function applyPracticePrefs() {
 if(!practiceLocalReady||!practiceSyncReady)return;
 const id=practiceVideoId();if(!id)return;
 if(id!==practiceTrack){practiceTrack=id;practiceFullSignature='';}
 const prefs=practicePrefs();let changed=false,readingsChanged=false;
 for(const k of ['fontSize','readingJapanese','readingEnglish'])if(STATE[k]!==prefs[k]){changed=true;if(k!=='fontSize')readingsChanged=true;STATE[k]=prefs[k];}
 if(changed){applySettings();if(readingsChanged)void refreshLyricsReadings();}
}
function reportPracticeLoadError() {
 if(typeof lyricsToolsEl==='undefined'||!lyricsToolsEl)return;
 const message=Object.values(practiceLoadErrors).join(' ');
 let notice=lyricsToolsEl.querySelector('#ytmls-practice-load-status');
 if(!notice&&!message)return;
 if(!notice){notice=document.createElement('span');notice.id='ytmls-practice-load-status';notice.setAttribute('role','status');lyricsToolsEl.append(notice);}
 if(notice.textContent!==message)notice.textContent=message;
 notice.hidden=!message;
}
function loadPracticeSettings(area) {
 if(practiceSettingsLoads[area])return practiceSettingsLoads[area];
 const operation=new Promise(resolve=>{
  const attempt=(number)=>{
   const complete=(data,failure)=>{
    if(failure){
     practiceLoadErrors[area]=number<3?'曲別設定を読み込めませんでした。自動で再試行しています。':'曲別設定を読み込めませんでした。「この曲の表示設定」から再試行できます。';
     reportPracticeLoadError();
     if(number<3)setTimeout(()=>attempt(number+1),[500,1500,3000][number]);else resolve(false);
     return;
    }
    delete practiceLoadErrors[area];
    if(area==='local'){practiceData=data[PRACTICE_KEY]||{};practiceLocalReady=true;}
    else {practiceGlobal={fontSize:Number(data.fontSize)||32,readingJapanese:data.readingJapanese!==false,readingEnglish:data.readingEnglish!==false};practiceSyncReady=true;}
    reportPracticeLoadError();applyPracticePrefs();void refreshPracticeExtras();resolve(true);
   };
   try {chrome.storage[area].get(area==='local'?{[PRACTICE_KEY]:{}}:practiceGlobal,data=>{
    const failure=chrome.runtime.lastError;complete(data||{},failure);
   });}catch(error){complete({},error);}
  };
  attempt(0);
 });
 practiceSettingsLoads[area]=operation;
 void operation.then(()=>{delete practiceSettingsLoads[area];});
 return operation;
}
function initPracticeStorage() {
 document.addEventListener('fullscreenchange',()=>{if(practiceFullscreen?.dataset.native==='true'&&document.fullscreenElement!==practiceFullscreen)closePracticeFullscreen(false);});
 void loadPracticeSettings('local');void loadPracticeSettings('sync');
 chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local'&&changes[PRACTICE_KEY]){practiceData=changes[PRACTICE_KEY].newValue||{};applyPracticePrefs();void refreshPracticeExtras();}
  if(area==='sync'){for(const k of Object.keys(practiceGlobal))if(changes[k])practiceGlobal[k]=changes[k].newValue??(k==='fontSize'?32:true);applyPracticePrefs();}
 });
}
function practicePane(title) {
 closeLyricsToolsPane();lyricsToolsPaneMode='practice';lyricsToolsPaneEl.replaceChildren();lyricsToolsPaneEl.hidden=false;
 const h=document.createElement('div');h.className='ytmls-tools-heading';h.textContent=title;lyricsToolsPaneEl.append(h);
 const body=document.createElement('div');body.className='ytmls-practice-form';lyricsToolsPaneEl.append(body);
 const status=document.createElement('p');status.className='ytmls-practice-status';status.setAttribute('role','status');body.append(status);
 const close=document.createElement('button');close.textContent='閉じる';close.className='ytmls-tool-button';close.addEventListener('click',closeLyricsToolsPane);lyricsToolsPaneEl.append(close);
 lyricsToolsPaneEl.scrollTop=0;
 requestAnimationFrame(()=>{if(lyricsToolsPaneMode==='practice')lyricsToolsPaneEl.scrollTop=0;});
 return {body,status,id:practiceVideoId(),lines:STATE.lines};
}
function practiceButton(body,label,fn) {const b=document.createElement('button');b.type='button';b.className='ytmls-tool-button';b.textContent=label;body.append(b);b.addEventListener('click',fn);return b;}
function practiceField(body,label,type,value) {
 const l=document.createElement('label');l.className='ytmls-practice-field';const t=document.createElement('span');t.textContent=label;const input=document.createElement(type==='textarea'?'textarea':'input');if(type!=='textarea')input.type=type;
 l.append(t);
 if(type==='checkbox'){
  input.checked=Boolean(value);input.setAttribute('role','switch');
  const control=document.createElement('span');control.className='ytmls-practice-switch';
  const visual=document.createElement('span');visual.className='ytmls-practice-switch-track';visual.setAttribute('aria-hidden','true');
  control.append(input,visual);l.append(control);
 }else{input.value=String(value??'');l.append(input);}
 body.append(l);return input;
}
function practiceGuard(pane) {if(!practiceCurrent(pane.id,pane.lines)){pane.status.textContent='曲が変わりました。開き直してください。';return false;}return true;}
let practiceSettingsSaveQueue=Promise.resolve();
function queuePracticeSettingsSave(operation) {
 const result=practiceSettingsSaveQueue.then(operation);
 practiceSettingsSaveQueue=result.catch(()=>{});
 return result;
}
function showTrackDisplay() {
 const p=practicePane('この曲の表示設定');
 const editingPrefs=()=>({...practiceGlobal,...(practiceEntry(p.id).settings||{})});
 if(!practiceLocalReady||!practiceSyncReady){
  p.status.textContent=Object.values(practiceLoadErrors).join(' ')||'曲別設定を読み込んでいます。';
  const retry=practiceButton(p.body,'設定の読み込みを再試行',async()=>{
   retry.disabled=true;p.status.textContent='設定を読み込んでいます…';
   await Promise.all([practiceLocalReady?true:loadPracticeSettings('local'),practiceSyncReady?true:loadPracticeSettings('sync')]);
   if(!p.body.isConnected||!practiceCurrent(p.id,p.lines))return;
   if(practiceLocalReady&&practiceSyncReady)showTrackDisplay();
   else {retry.disabled=false;p.status.textContent=Object.values(practiceLoadErrors).join(' ');}
  });
  return;
 }

 const prefs=editingPrefs();
 p.status.textContent='変更すると、この曲だけに自動保存されます。共通設定がOFFの読み仮名は表示されません。';
 const size=practiceField(p.body,'文字サイズ（10〜100px）','number',prefs.fontSize);size.min='10';size.max='100';
 const ja=practiceField(p.body,'日本語ふりがな','checkbox',prefs.readingJapanese),en=practiceField(p.body,'英語カタカナ読み','checkbox',prefs.readingEnglish);
 const ro=practiceField(p.body,'ローマ字を表示','checkbox',prefs.showRomaji);
 const tr=practiceField(p.body,'和訳を表示（外国語の歌詞）','checkbox',prefs.showTranslation);
 const metadata={title:STATE.lastDisplayedTitle||'',artist:STATE.lastDisplayedArtist||''};let revision=0;
 const report=(version,text)=>{if(version===revision&&p.body.isConnected&&practiceCurrent(p.id,p.lines))p.status.textContent=text;};
 const save=(key,value)=>{
  if(!practiceGuard(p))return;
  const version=++revision;
  p.status.textContent='保存中…';
  void queuePracticeSettingsSave(()=>{
   const entry=practiceEntry(p.id);
   return savePracticeEntry(p.id,{...entry,...metadata,settings:{...entry.settings,[key]:value}});
  }).then(()=>report(version,'自動保存しました'),e=>report(version,'保存できませんでした：'+e.message));
 };
 size.addEventListener('change',()=>{
  const fontSize=Number(size.value);
  if(!size.value||!Number.isFinite(fontSize)||fontSize<10||fontSize>100){p.status.textContent='文字サイズは10〜100です';return;}
  save('fontSize',fontSize);
 });
 for(const [field,key] of [[ja,'readingJapanese'],[en,'readingEnglish'],[ro,'showRomaji']]){
  field.addEventListener('change',()=>save(key,field.checked));
 }
 // Turning it on may need the language downloaded first; that starts here, from the click.
 tr.addEventListener('change',()=>{save('showTranslation',tr.checked);if(tr.checked)void startLyricsTranslationFromClick(p.lines,text=>{if(p.body.isConnected)p.status.textContent=text;});});
 practiceButton(p.body,'共通設定に戻す',()=>{
  if(!practiceGuard(p))return;
  const version=++revision;p.status.textContent='保存中…';
  void queuePracticeSettingsSave(()=>{const entry={...practiceEntry(p.id),...metadata};delete entry.settings;return savePracticeEntry(p.id,entry);}).then(()=>{
   if(version!==revision||!p.body.isConnected||!practiceCurrent(p.id,p.lines))return;
   const restored=editingPrefs();size.value=String(restored.fontSize);ja.checked=restored.readingJapanese;en.checked=restored.readingEnglish;ro.checked=Boolean(restored.showRomaji);tr.checked=Boolean(restored.showTranslation);report(version,'共通の表示設定に戻しました');
  },e=>report(version,'保存できませんでした：'+e.message));
 });
}
function handlePracticeLineKey(event,id,lines,row) {
 if(!['Enter',' '].includes(event.key)||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.isComposing)return;
 event.preventDefault();event.stopPropagation();
 if(event.repeat||!practiceCurrent(id,lines))return;
 if(event.key==='Enter')row.click();else requestPlayerToggle(id);
}
function handlePracticeFullscreenSpace(event) {
 const box=practiceFullscreen;
 if(!box||event.key!==' ')return;
 if(event.type==='keyup'){
  if(!box.spaceHandled)return;
  box.spaceHandled=false;event.preventDefault();event.stopImmediatePropagation();return;
 }
 if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.isComposing)return;
 const target=event.target;
 if(target?.isContentEditable||target?.closest?.('input,textarea,select,[role="textbox"],.ytmls-full-close,.ytmls-full-size button'))return;
 box.spaceHandled=true;event.preventDefault();event.stopImmediatePropagation();
 if(event.repeat||!STATE.enabled)return;
 const id=practiceVideoId();if(id)requestPlayerToggle(id);
}
function practiceSeek(index) {
 if(!practiceCurrent(STATE.displayedVideoId)||!listEl?.children[index])return;
 listEl.children[index].click();
}
async function refreshPracticeExtras() {
 const token=++practiceExtrasGeneration;const id=practiceVideoId(),lines=STATE.lines,list=listEl;if(!list||!practiceCurrent(id,lines))return;
 if(!practiceLocalReady||!practiceSyncReady)return;
 const prefs=practicePrefs();
 for(const row of list.children)for(const old of row.querySelectorAll('.ytmls-extra'))old.remove();
 let tokenizer=null;if(prefs.showRomaji){try{tokenizer=await getJapaneseReadingTokenizer();}catch(_){if(token===practiceExtrasGeneration&&practiceCurrent(id,lines))showLyricsReadingStatus('ローマ字辞書を読み込めませんでした。ページを再読み込みしてください。');}}
 for(let i=0;i<lines.length;i++){
  if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines)||list!==listEl)return;
  const row=list.children[i],line=lines[i];if(!row)continue;
  const add=(kind,text)=>{if(!text)return;const el=document.createElement('span');el.className=`ytmls-extra ytmls-${kind}`;el.textContent=text;row.append(el);};
  if(prefs.showRomaji&&tokenizer&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(line.text||'')){
   try{let romaji=practiceRomajiCache.get(line.text);if(romaji===undefined){const tokens=await tokenizer.tokenize(line.text);romaji=readingTokensToRomaji(tokens);practiceRomajiCache.set(line.text,romaji);if(practiceRomajiCache.size>300)practiceRomajiCache.delete(practiceRomajiCache.keys().next().value);}if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines))return;add('romaji',romaji);}catch(_){showLyricsReadingStatus('一部のローマ字を生成できませんでした');}
  }
 }
 if(prefs.showTranslation&&typeof prepareLyricsTranslation==='function'){
  const prep=await prepareLyricsTranslation(lines);
  if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines)||list!==listEl)return;
  if(prep.error)showTranslationNotice(prep.error);
  else{
   let failed=false;
   for(let i=0;i<lines.length;i++){
    const row=list.children[i],text=lines[i]?.text||'';if(!row||!lyricsLineNeedsTranslation(text))continue;
    let translated='';
    try{translated=await translateLyricsLine(prep.source,text);}
    catch(_){failed=true;break;}
    if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines)||list!==listEl)return;
    if(translated&&translated!==text){const el=document.createElement('span');el.className='ytmls-extra ytmls-translation';el.lang='ja';el.textContent=translated;row.append(el);}
   }
   // Usually the language is not downloaded yet: that needs a click (the browser asks for one).
   if(failed)showTranslationNotice(prep.availability==='available'?'和訳の一部を作れませんでした':'「その他 → 和訳を表示」をもう一度押すと、翻訳の準備（言語データのダウンロード）を始めます');
  }
 }
 practiceFullSignature='';scheduleTrackingRealignment();
}
// From a click (the browser lets a page download a translation language only then): checks the
// lyrics' language and gets its translator ready, then shows the translations.
// A translation notice above the lyrics goes away by itself after a few seconds (unless it is a
// progress line that the next one replaces). It is not cleared if something else was said since.
let translationNoticeTimer=0;
function showTranslationNotice(text,keep=false) {
 showLyricsReadingStatus(text);
 clearTimeout(translationNoticeTimer);
 if(keep)return;
 translationNoticeTimer=setTimeout(()=>{
  const status=lyricsToolsEl?.querySelector('#ytmls-reading-status');
  if(status&&status.textContent===text)showLyricsReadingStatus('');
 },5000);
}
async function startLyricsTranslationFromClick(lines,paneReport=null) {
 if(typeof prepareLyricsTranslation!=='function')return;
 // Said above the lyrics, and in the display settings pane when it is the one open.
 const report=(text,keep=false)=>{showTranslationNotice(text,keep);paneReport?.(text);};
 const prep=await prepareLyricsTranslation(lines);
 if(prep.error){report(prep.error);return;}
 const downloading=prep.availability!=='available';
 if(downloading){report('和訳の準備をしています（初回は言語データのダウンロードに少し時間がかかります）…',true);lyricsTranslationProgress=loaded=>report(`和訳の言語データをダウンロード中… ${Math.round(loaded*100)}%`,true);}
 try{await lyricsTranslator(prep.source);}catch(_){report('和訳の準備ができませんでした。もう一度お試しください');return;}
 finally{lyricsTranslationProgress=null;}
 if(downloading)report('和訳の準備ができました');
 void refreshPracticeExtras();
}
function setTrackTranslation(on) {
 const id=practiceVideoId();if(!practiceCurrent(id)||!practiceLocalReady||!practiceSyncReady)return;
 const lines=STATE.lines;
 practicePendingSettings[id]={...(practicePendingSettings[id]||{}),showTranslation:on};
 void refreshPracticeExtras();
 if(on)void startLyricsTranslationFromClick(lines);
 void queuePracticeSettingsSave(()=>savePracticeEntry(id,{...practiceEntry(id),settings:{...(practiceEntry(id).settings||{}),showTranslation:on}}))
  .then(()=>{if(practicePendingSettings[id]?.showTranslation===on){delete practicePendingSettings[id].showTranslation;if(!Object.keys(practicePendingSettings[id]).length)delete practicePendingSettings[id];}},e=>{if(typeof reportSaveError==='function')reportSaveError(e);});
}
function closePracticeFullscreen(animate = true) {
 const box = practiceFullscreen;
 if (!box || box.inert) return;
 box.inert = true;
 document.removeEventListener('keydown', handlePracticeFullscreenSpace, true);
 document.removeEventListener('keyup', handlePracticeFullscreenSpace, true);
 clearTimeout(box.closeTimer);
 box.resizeObserver?.disconnect();
 cancelAnimationFrame(box.nowFrame||0); clearTimeout(box.nowTimer||0);
 const finish = () => {
  practiceFullscreen = null;
  const exiting = document.fullscreenElement === box ? document.exitFullscreen() : Promise.resolve();
  box.remove();
  void exiting.catch(() => {}).finally(() => {
   if (!practiceFullscreen && box.returnFocus?.isConnected) box.returnFocus.focus();
  });
 };
 if (animate === false || !playerFeedbackEnabled()) { finish(); return; }
 // Fades out with a slight step back: only opacity and transform change, which the graphics card
 // does on its own. (It shrank back into the "その他" button before, by animating the clip of a
 // window-sized layer and the background's blur: both were drawn again for every frame.)
 box.animate([{opacity:1,transform:'none'},{opacity:0,transform:'scale(.985)'}], {duration:180,easing:'ease-in',fill:'forwards'}).finished.then(finish,finish);
}
function paintPracticeBackground(box) {
 const canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d');
 const glass=document.getElementById('music-glass-backdrop');
 if(glass?.tagName==='CANVAS'){ctx.clearRect(0,0,96,96);ctx.drawImage(glass,0,0,96,96);canvas.dataset.art='';return;}
 const image=document.querySelector('ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-player #song-image img');
 const art=image?.currentSrc||image?.src||'';
 if(!image?.complete||!image.naturalWidth||canvas.dataset.art===art)return;
 canvas.dataset.art=art;const side=Math.min(image.naturalWidth,image.naturalHeight);
 ctx.clearRect(0,0,96,96);ctx.filter='blur(5px) saturate(1.2) brightness(.55)';
 ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,-12,-12,120,120);ctx.filter='none';
}
function openPracticeFullscreen() {
 if (!STATE.enabled || !STATE.lines.length || practiceFullscreen) return;
 const box=document.createElement('div');box.id='ytmls-fullscreen';box.setAttribute('role','dialog');box.setAttribute('aria-label','全画面歌詞');box.setAttribute('aria-modal','true');
 const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96;canvas.className='ytmls-full-backdrop';box.append(canvas);
 const haze=document.createElement('div');haze.className='music-glass-aurora ytmls-full-aurora';haze.setAttribute('aria-hidden','true');box.append(haze);
 const corner=document.createElement('div');corner.className='ytmls-full-corner';box.append(corner);const close=practiceButton(corner,'閉じる',closePracticeFullscreen);close.className='ytmls-full-close';box.classList.add('ytmls-full-intro');box.closeTimer=setTimeout(()=>{if(practiceFullscreen===box)box.classList.remove('ytmls-full-intro');},3000);
 const toolbar = document.createElement('div');
 toolbar.className = 'ytmls-full-size';
 const sizeControls = document.createElement('div');
 sizeControls.className = 'ytmls-full-group';
 sizeControls.setAttribute('role', 'group');
 sizeControls.setAttribute('aria-label', '歌詞の文字サイズ');
 toolbar.append(sizeControls);
 box.append(toolbar);
 let scale = 100;
 const resize = delta => {
  scale = Math.min(150, Math.max(70, scale + delta));
  box.style.setProperty('--ytmls-full-font-scale', String(scale / 100));
  smaller.disabled = scale <= 70;
  larger.disabled = scale >= 150;
 };
 const smaller = practiceButton(sizeControls, 'A−', () => resize(-10));
 const larger = practiceButton(sizeControls, 'A+', () => resize(10));
 // Starts a step below full size: at full size a long line filled the lyrics column and wrapped.
 resize(-10);
 smaller.setAttribute('aria-label', '歌詞の文字を小さくする');
 larger.setAttribute('aria-label', '歌詞の文字を大きくする');
 // The lyrics are left-aligned, like the Mac (the left / centre buttons were taken out; an older
 // choice kept in storage or backups is not used).
 box.dataset.align = 'left';
 // Header: small cover, title and artist (kept in step with the song in refreshPracticeFullscreen).
 const head=document.createElement('header');head.className='ytmls-full-head';
 const cover=document.createElement('img');cover.className='ytmls-full-cover';cover.alt='';cover.decoding='async';
 const meta=document.createElement('div');meta.className='ytmls-full-meta';
 const title=document.createElement('h1');const artist=document.createElement('p');artist.className='ytmls-full-artist';
 meta.append(title,artist);head.append(cover,meta);box.append(head);updatePracticeFullscreenHeader(box);const list=document.createElement('div');list.className='ytmls-full-list';box.append(list);
 if(typeof buildFullscreenNowPlaying==='function')buildFullscreenNowPlaying(box);
 box.returnFocus=document.activeElement;document.body.append(box);practiceFullscreen=box;trackingDisplayResumedAt=performance.now();document.addEventListener('keydown',handlePracticeFullscreenSpace,true);document.addEventListener('keyup',handlePracticeFullscreenSpace,true);practiceFullSignature='';practiceFullIndex=-1;refreshPracticeFullscreen();box.tabIndex=-1;box.focus();
 box.resizeObserver=new ResizeObserver(()=>{if(practiceFullscreen===box){box.pendingFollow=true;syncPracticeFullscreenTracking();}});box.resizeObserver.observe(list);
 const pause=()=>{box.manualUntil=performance.now()+(STATE.manualScrollReturnMs||3500);box.pendingFollow=true;box.dataset.browsing='true';};
 // Scrolled away from the current line: a button back to it, at once (it also comes back by itself
 // after the set time, as before).
 const back=document.createElement('button');back.type='button';back.className='ytmls-full-return';back.textContent='今の歌詞に戻る';
 back.addEventListener('click',()=>{box.manualUntil=0;box.pendingFollow=true;syncPracticeFullscreenTracking();
  // Before the first line (no current line to go to): back to the top.
  if(box.dataset.browsing==='true'){delete box.dataset.browsing;list.scrollTo({top:0,behavior:'smooth'});}
  box.focus({preventScroll:true});});
 box.append(back);list.addEventListener('wheel',pause,{passive:true});list.addEventListener('touchmove',pause,{passive:true});list.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))pause();});
 box.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();closePracticeFullscreen();}else if(e.key==='Tab'){const buttons=[...box.querySelectorAll('button:not(:disabled)')];const first=buttons[0],last=buttons.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});

 // It fills the browser window, not the whole screen: in the browser's fullscreen, Chrome puts its
 // own "×" at the top whenever the mouse goes up there, and nothing in the page can hide it (F11
 // still makes the browser fullscreen). It fades in with a slight step forward: only opacity and
 // transform change, which the graphics card does on its own (it grew out of the "その他" button
 // before, by animating the clip of a window-sized layer and the background's blur, both drawn
 // again for every frame).
 if(playerFeedbackEnabled())box.animate([{opacity:0,transform:'scale(.985)'},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.2,.8,.3,1)'});
}
function updatePracticeFullscreenHeader(box) {
 // Runs on every refresh: YouTube Music often swaps the cover after the new lyrics are shown.
 const heading=box.querySelector('.ytmls-full-head h1'),titleText=STATE.lastDisplayedTitle||'歌詞';
 if(heading.textContent!==titleText)heading.textContent=titleText;
 const artist=box.querySelector('.ytmls-full-artist'),artistText=STATE.lastDisplayedArtist||'';
 if(artist.textContent!==artistText)artist.textContent=artistText;artist.hidden=!artistText;
 const image=document.querySelector('ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-player #song-image img');
 const src=image?.currentSrc||image?.src||'';const cover=box.querySelector('.ytmls-full-cover');
 if(cover.getAttribute('src')!==src){if(src)cover.src=src;else cover.removeAttribute('src');}
 if(cover.hidden!==!src)cover.hidden=!src;
}
function refreshPracticeFullscreen() {
 const box=practiceFullscreen;if(!box || box.inert)return;if(!STATE.enabled){closePracticeFullscreen(false);return;}
 paintPracticeBackground(box);updatePracticeFullscreenHeader(box);
 const sig=[STATE.displayedVideoId,STATE.activeCandidateId,practiceExtrasGeneration,STATE.lines.length].join(':');const list=box.querySelector('.ytmls-full-list');
 if(sig!==practiceFullSignature){practiceFullSignature=sig;practiceFullIndex=-1;const restoreFocus=list.contains(document.activeElement);list.replaceChildren();if(restoreFocus)box.focus({preventScroll:true});const renderedId=STATE.displayedVideoId,renderedLines=STATE.lines;for(let i=0;i<STATE.lines.length;i++){const b=document.createElement('button');b.className='ytmls-full-line ytmls-line';b.append(...[...(listEl?.children[i]?.childNodes||[])].map(x=>x.cloneNode(true)));if(!b.childNodes.length)b.textContent=STATE.lines[i].text;b.addEventListener('keydown',e=>handlePracticeLineKey(e,renderedId,renderedLines,b));b.addEventListener('click',()=>{if(practiceCurrent(renderedId,renderedLines)){box.manualUntil=0;box.pendingFollow=true;practiceSeek(i);}});list.append(b);}}
 syncPracticeFullscreenTracking();
}
function syncPracticeFullscreenTracking() {
 const box=practiceFullscreen;if(!box)return;
 const list=box.querySelector('.ytmls-full-list');
 const tracking=STATE.trackingEnabled!==false&&practiceCurrent(STATE.displayedVideoId);
 box.dataset.wordTracking=tracking?(STATE.wordTrackingStyle||'smooth'):'off';box.dataset.wordGlow=STATE.wordGlow===false?'off':'on';box.dataset.trackingMode=tracking?'auto':'off';
 const index=tracking?STATE.currentIndex:-1,changed=index!==practiceFullIndex;
 box.dataset.focusFade=tracking&&index>=0&&STATE.focusFade!==false?'on':'off';
 if(changed){practiceFullIndex=index;for(let i=0;i<list.children.length;i++){list.children[i].classList.toggle('active',i===index);list.children[i].classList.toggle('ytmls-active',i===index);const distance=index>=0?Math.abs(i-index):999;list.children[i].classList.toggle('ytmls-near',distance===1);list.children[i].classList.toggle('ytmls-middle',distance===2);list.children[i].classList.toggle('ytmls-upcoming',index>=0&&i>index);}box.pendingFollow=true;}
 const row=list.children[index],original=listEl?.children[index];
 if(row&&original){
  const source=original.querySelectorAll('.ytmls-word'),target=row.querySelectorAll('.ytmls-word');
  source.forEach((word,i)=>{if(!target[i])return;if(target[i].className!==word.className)target[i].className=word.className;if(target[i].style.cssText!==word.style.cssText)target[i].style.cssText=word.style.cssText;});
 }
 if(tracking&&row&&box.pendingFollow&&performance.now()>=(box.manualUntil||0)){
  const rect=list.getBoundingClientRect(),lineRect=row.getBoundingClientRect();
  const top=Math.max(0,list.scrollTop+lineRect.top-rect.top+lineRect.height/2-list.clientHeight*(STATE.trackingPosition||42)/100);
  const smooth=changed&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches&&!document.documentElement.classList.contains('ytmls-lyrics-motion-lightweight');
  cancelAnimationFrame(box.scrollFrame||0);box.scrollFrame=0;
  delete box.dataset.browsing;
  if(smooth&&typeof lyricsScrollEase==='function')animateFullscreenScroll(box,list,top);
  else list.scrollTo({top,behavior:'instant'});
  box.pendingFollow=false;
 }
}
// Same gentle overshoot as the lyrics panel; manual scrolling stops it.
function animateFullscreenScroll(box,list,target) {
 const start=list.scrollTop,startedAt=performance.now();
 const bounce=!document.documentElement.classList.contains('ytmls-extra-motion-disabled');
 const duration=bounce?Math.min(560,Math.max(400,360+Math.abs(target-start)*.3)):260;
 const step=now=>{
  box.scrollFrame=0;
  if(practiceFullscreen!==box||performance.now()<(box.manualUntil||0))return;
  const progress=Math.min(1,Math.max(0,(now-startedAt)/duration));
  list.scrollTo({top:start+(target-start)*lyricsScrollEase(progress,bounce),behavior:'instant'});
  if(progress<1)box.scrollFrame=requestAnimationFrame(step);
 };
 box.scrollFrame=requestAnimationFrame(step);
}
function ensurePracticeControls() {
 const menu=lyricsToolsEl?.querySelector('.ytmls-more-menu');if(!menu)return;
 const group = menu.querySelector('#ytmls-practice-controls');
 if (!group) return;
 if (!group.querySelector('button')) {
  for(const [title,fn,icon] of [['この曲の表示設定',showTrackDisplay,'sliders'],['全画面歌詞ビュー',openPracticeFullscreen,'expand']])practiceButton(group,title,()=>{const details=menu.closest('details');if(details)closeMoreMenu(details);fn();}).dataset.icon=icon;
 }
 const available=practiceCurrent(STATE.displayedVideoId)&&STATE.lines.length>0;
 for(const button of group.querySelectorAll(':scope > button'))button.disabled=!available;
 let translate=group.querySelector('#ytmls-translation-toggle');
 if(!translate){translate=practiceButton(group,'和訳を表示',()=>{const details=menu.closest('details');if(details)closeMoreMenu(details);setTrackTranslation(!practicePrefs().showTranslation);});translate.id='ytmls-translation-toggle';translate.dataset.icon='translate';translate.setAttribute('aria-description','外国語の歌詞の下に日本語訳を出します（この曲だけに保存）');}
 const showing=available&&Boolean(practicePrefs().showTranslation);
 setTextIfChanged(translate,showing?'和訳を隠す':'和訳を表示');
 translate.disabled=!available||!practiceLocalReady||!practiceSyncReady;
}
function practiceTick() {
 reportPracticeLoadError();applyPracticePrefs();ensurePracticeControls();if(typeof ensureEnhancementControls === "function")ensureEnhancementControls();if(typeof ensureSleepTimerControl==="function")ensureSleepTimerControl();if(typeof ensureLineLoopControl==="function")ensureLineLoopControl();if(typeof ensureLyricsFinderControl==="function")ensureLyricsFinderControl();if(typeof ensureEnglishReadingsControl==="function")ensureEnglishReadingsControl();if(typeof ensureListeningControl==="function")ensureListeningControl();refreshPracticeFullscreen();
}
