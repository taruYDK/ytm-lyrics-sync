// Per-track display and fullscreen controls. Original timed rows remain authoritative.
const PRACTICE_NEAR_PX=120; // how close the pointer must come to show the fullscreen corner buttons
const PRACTICE_KEY = 'ytmlsTrackDisplayV280';
// showTranslation: 和訳 for every song (the settings page); each song can still turn it on or off.
// fontSizePerSong: 文字サイズを曲ごとに覚える (the settings page): 小・中・大 then save for the song only.
const PRACTICE_GLOBAL_DEFAULTS={fontSize:32,readingJapanese:true,readingEnglish:true,showTranslation:false,fontSizePerSong:false};
let practiceData = {}, practiceGlobal = {...PRACTICE_GLOBAL_DEFAULTS};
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
 // The text size is one for every song (小・中・大 in the menu and the settings page set it), unless
 // 文字サイズを曲ごとに覚える is on: then a song's own size (saved by 小・中・大) wins.
 if(!practiceGlobal.fontSizePerSong)prefs.fontSize=practiceGlobal.fontSize;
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
    else {practiceGlobal={fontSize:Number(data.fontSize)||32,readingJapanese:data.readingJapanese!==false,readingEnglish:data.readingEnglish!==false,showTranslation:data.showTranslation===true,fontSizePerSong:data.fontSizePerSong===true};practiceSyncReady=true;}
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
  if(area==='sync'){
   for(const k of Object.keys(practiceGlobal))if(changes[k])practiceGlobal[k]=changes[k].newValue??PRACTICE_GLOBAL_DEFAULTS[k];
   applyPracticePrefs();
   if(changes.showTranslation)void refreshPracticeExtras();
   if(changes.fontSizePerSong&&typeof ensurePracticeControls==='function')ensurePracticeControls();
  }
 });
}
function practiceButton(body,label,fn) {const b=document.createElement('button');b.type='button';b.className='ytmls-tool-button';b.textContent=label;body.append(b);b.addEventListener('click',fn);return b;}
let practiceSettingsSaveQueue=Promise.resolve();
function queuePracticeSettingsSave(operation) {
 const result=practiceSettingsSaveQueue.then(operation);
 practiceSettingsSaveQueue=result.catch(()=>{});
 return result;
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
 let tokenizer=null;if(prefs.showRomaji){try{tokenizer=await getJapaneseReadingTokenizer();}catch(_){if(token===practiceExtrasGeneration&&practiceCurrent(id,lines))showLyricsReadingStatus('ローマ字辞書を読み込めませんでした。ページを再読み込みしてください。',{hideAfter:8000});}}
 for(let i=0;i<lines.length;i++){
  if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines)||list!==listEl)return;
  const row=list.children[i],line=lines[i];if(!row)continue;
  const add=(kind,text)=>{if(!text)return;const el=document.createElement('span');el.className=`ytmls-extra ytmls-${kind}`;el.textContent=text;row.append(el);};
  if(prefs.showRomaji&&tokenizer&&/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(line.text||'')){
   try{let romaji=practiceRomajiCache.get(line.text);if(romaji===undefined){const tokens=await tokenizer.tokenize(line.text);romaji=readingTokensToRomaji(tokens);practiceRomajiCache.set(line.text,romaji);if(practiceRomajiCache.size>300)practiceRomajiCache.delete(practiceRomajiCache.keys().next().value);}if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines))return;add('romaji',romaji);}catch(_){showLyricsReadingStatus('一部のローマ字を生成できませんでした',{hideAfter:8000});}
  }
 }
 if(prefs.showTranslation&&typeof prepareLyricsTranslation==='function'){
  const prep=await prepareLyricsTranslation(lines);
  if(token!==practiceExtrasGeneration||!practiceCurrent(id,lines)||list!==listEl)return;
  // On for every song (not this one by its own switch): a Japanese song, or one the browser cannot
  // translate, says nothing (that would show on every such song).
  const own=(practiceEntry(id).settings||{}).showTranslation===true||practicePendingSettings[id]?.showTranslation===true;
  if(prep.error){if(own)showTranslationNotice(prep.error);}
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
   // On for every song: said once per language (the lyrics are refreshed several times per song).
   if(failed&&(own||!translationAskedFor.has(prep.source))){
    translationAskedFor.add(prep.source);
    showTranslationNotice(prep.availability==='available'?'和訳の一部を作れませんでした':'「…」メニューの「和訳」を入れ直すと、翻訳の準備（言語データのダウンロード）を始めます');
   }
  }
 }
 practiceFullSignature='';scheduleTrackingRealignment();
}
// A translation notice above the lyrics goes away by itself after a few seconds (unless it is a
// progress line that the next one replaces). It is not cleared if something else was said since.
let translationNoticeTimer=0;
const translationAskedFor=new Set(); // languages already told about (on for every song)
function showTranslationNotice(text,keep=false) {
 // With the "…" menu open the 和訳 row says it, so no second copy under the buttons.
 const menuOpen=Boolean(lyricsToolsEl?.querySelector('#ytmls-more')?.open);
 showLyricsReadingStatus(menuOpen?'':text);showTranslationMenuNote(text);
 clearTimeout(translationNoticeTimer);
 if(keep)return;
 translationNoticeTimer=setTimeout(()=>{
  const status=lyricsToolsEl?.querySelector('#ytmls-reading-status');
  if(status&&status.textContent===text)showLyricsReadingStatus('');
  const note=lyricsToolsEl?.querySelector('#ytmls-translation-note');
  if(note&&note.textContent===text)showTranslationMenuNote('');
 },5000);
}
// The same note as a second line in the 和訳 row, for when the "…" menu is open and covers the one
// under the buttons.
function showTranslationMenuNote(text) {
 const name=lyricsToolsEl?.querySelector('#ytmls-practice-controls > button[data-setting="showTranslation"] .ytmls-menu-name');if(!name)return;
 let note=name.querySelector('#ytmls-translation-note');
 if(!note){if(!text)return;note=document.createElement('span');note.id='ytmls-translation-note';note.className='ytmls-menu-sub';note.setAttribute('role','status');name.append(note);}
 note.textContent=text;note.hidden=!text;
}
// From a click (the browser lets a page download a translation language only then): checks the
// lyrics' language and gets its translator ready, then shows the translations.
async function startLyricsTranslationFromClick(lines) {
 if(typeof prepareLyricsTranslation!=='function')return;
 const prep=await prepareLyricsTranslation(lines);
 if(prep.error){showTranslationNotice(prep.error);return;}
 const downloading=prep.availability!=='available';
 if(downloading){showTranslationNotice('和訳の準備をしています（初回は言語データのダウンロードに少し時間がかかります）…',true);lyricsTranslationProgress=loaded=>showTranslationNotice(`和訳の言語データをダウンロード中… ${Math.round(loaded*100)}%`,true);}
 try{await lyricsTranslator(prep.source);}catch(_){showTranslationNotice('和訳の準備ができませんでした。もう一度お試しください');return;}
 finally{lyricsTranslationProgress=null;}
 if(downloading)showTranslationNotice('和訳の準備ができました');
 void refreshPracticeExtras();
}
function closePracticeFullscreen(animate = true) {
 const box = practiceFullscreen;
 if (!box || box.inert) return;
 box.inert = true;
 returnPracticeMoreMenu(box);
 if(box.glassPainted)document.removeEventListener('ytmls-glass-artwork-painted',box.glassPainted);
 // The page underneath moves again from the moment the lyrics start to fade away.
 document.documentElement.classList.remove('ytmls-fullscreen-open');
 // The page is drawn again before the artwork flies back into it (it measures where to land).
 clearTimeout(box.stillTimer); document.documentElement.classList.remove('ytmls-fullscreen-still');
 // The panel's list scrolls by itself when the page is drawn again (or set aside): not by hand.
 autoScrollUntil=performance.now()+400;
 // The panel's lyrics did not follow while hidden: back to the current line.
 if (typeof scheduleTrackingRealignment === 'function') scheduleTrackingRealignment();
 document.removeEventListener('keydown', handlePracticeFullscreenSpace, true);
 document.removeEventListener('keyup', handlePracticeFullscreenSpace, true);
 clearTimeout(box.closeTimer);
 box.resizeObserver?.disconnect();
 cancelAnimationFrame(box.nowFrame||0); clearTimeout(box.nowTimer||0);
 clearTimeout(box.idleTimer||0); box.idleTimer=0; box.nowCenterObserver?.disconnect(); box.nowCenterObserver=null; clearTimeout(box.hintTimer||0); delete box.dataset.hint; cancelAnimationFrame(box.scrollFrame||0); box.scrollFrame=0;
 const finish = () => {
  practiceFullscreen = null;
  const exiting = document.fullscreenElement === box ? document.exitFullscreen() : Promise.resolve();
  box.remove();
  void exiting.catch(() => {}).finally(() => {
   if (!practiceFullscreen && box.returnFocus?.isConnected) box.returnFocus.focus();
  });
 };
 if (animate === false || !playerFeedbackEnabled()) { box.coverFlight?.cancel(); finish(); return; }
 // Fades out with a slight step back: only opacity and transform change, which the graphics card
 // does on its own. (It shrank back into the "その他" button before, by animating the clip of a
 // window-sized layer and the background's blur: both were drawn again for every frame.)
 flyPracticeCover(box,false);
 box.animate([{opacity:1,transform:'none'},{opacity:0,transform:'scale(.985)'}], {duration:180,easing:'ease-in',fill:'forwards'}).finished.then(finish,finish);
}
// The background's colours change with the song: the last one stays on top as a copy and fades away
// (instead of switching in one frame). Music Glass paints its new background at once when the cover
// has loaded (ytmls-glass-artwork-painted); without it, when the picture drawn here changes.
function fadePracticeBackdrop(box,canvas){
 if(!canvas?.width||!playerFeedbackEnabled()||typeof canvas.animate!=='function')return;
 const old=document.createElement('canvas');old.width=canvas.width;old.height=canvas.height;old.className=canvas.className;old.setAttribute('aria-hidden','true');
 const ctx=old.getContext('2d');if(!ctx)return;ctx.drawImage(canvas,0,0);
 canvas.after(old);
 old.animate([{opacity:getComputedStyle(canvas).opacity},{opacity:0}],{duration:700,easing:'ease'}).finished.then(()=>old.remove(),()=>old.remove());
}
function paintPracticeBackground(box,fade=false) {
 const canvas=box.querySelector('canvas'),ctx=canvas.getContext('2d');
 const glass=document.getElementById('music-glass-backdrop');
 if(glass?.tagName==='CANVAS'){if(fade)fadePracticeBackdrop(box,canvas);ctx.clearRect(0,0,96,96);ctx.drawImage(glass,0,0,96,96);canvas.dataset.art='';return;}
 const image=document.querySelector('ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-player #song-image img');
 const art=image?.currentSrc||image?.src||'';
 if(!image?.complete||!image.naturalWidth||canvas.dataset.art===art)return;
 if(canvas.dataset.art)fadePracticeBackdrop(box,canvas);
 canvas.dataset.art=art;const side=Math.min(image.naturalWidth,image.naturalHeight);
 ctx.clearRect(0,0,96,96);ctx.filter='blur(5px) saturate(1.2) brightness(.55)';
 ctx.drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,-12,-12,120,120);ctx.filter='none';
}
function openPracticeFullscreen() {
 // Also without lyrics (the cover, the song and its controls; a note where the lyrics would be),
 // but not with no song at all.
 if (!STATE.enabled || practiceFullscreen || !practiceHasSong()) return;
 // The fullscreen lyrics follow the panel's rows (the current line, the sung words, the readings).
 // Opened before the lyrics tab was ever shown (from 次のコンテンツ, by pressing the cover), there
 // were no rows: the lines showed but never lit up or moved. The panel is made now, off the page,
 // and the lyrics drawn into it (the lyrics tab puts it in place when it is opened).
 if (typeof listEl !== 'undefined' && !listEl && typeof createPanel === 'function') {
  createPanel();
  if (listEl && typeof renderLines === 'function') renderLines();
 }
 const box=document.createElement('div');box.id='ytmls-fullscreen';box.setAttribute('role','dialog');box.setAttribute('aria-label','全画面歌詞');box.setAttribute('aria-modal','true');
 const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96;canvas.className='ytmls-full-backdrop';box.append(canvas);
 const haze=document.createElement('div');haze.className='music-glass-aurora ytmls-full-aurora';haze.setAttribute('aria-hidden','true');box.append(haze);
 const corner=document.createElement('div');corner.className='ytmls-full-corner';box.append(corner);const close=practiceButton(corner,'閉じる',closePracticeFullscreen);close.className='ytmls-full-close';
 // A round × like Apple's (the word 閉じる stays as its name for screen readers and as its tooltip).
 adoptPracticeMoreMenu(box,corner,close);
 box.glassPainted=()=>{if(practiceFullscreen===box&&!box.inert)paintPracticeBackground(box,true);};
 document.addEventListener('ytmls-glass-artwork-painted',box.glassPainted);
 close.setAttribute('aria-label','閉じる');close.title='閉じる（Esc）';close.innerHTML='<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
 const toolbar = document.createElement('div');
 toolbar.className = 'ytmls-full-size';
 const sizeControls = document.createElement('div');
 sizeControls.className = 'ytmls-full-group';
 sizeControls.setAttribute('role', 'group');
 sizeControls.setAttribute('aria-label', '歌詞の文字サイズ');
 toolbar.append(sizeControls);
 box.append(toolbar);
 // 閉じる and A−/A+ appear only when the pointer comes near them (or one has keyboard focus), not
 // whenever the mouse moves somewhere on the screen.
 const near=(el,x,y)=>{const r=el.getBoundingClientRect();return Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom))<=PRACTICE_NEAR_PX;};
 const setNear=(key,value)=>{const v=String(value);if(box.dataset[key]!==v)box.dataset[key]=v;};
 box.addEventListener('pointermove',e=>{setNear('nearSize',near(toolbar,e.clientX,e.clientY));setNear('nearClose',near(close,e.clientX,e.clientY)||Boolean(box.moreMenu&&near(box.moreMenu,e.clientX,e.clientY)));},{passive:true});
 box.addEventListener('pointerleave',()=>{setNear('nearSize',false);setNear('nearClose',false);});
 // Shown faintly for a few seconds once the view has opened, so they are found the first time
 // (style.css data-hint), then they fade away.
 box.hintTimer=setTimeout(()=>{if(practiceFullscreen!==box||box.inert)return;box.dataset.hint='true';
  box.hintTimer=setTimeout(()=>{delete box.dataset.hint;},2400);},600);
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
 box.returnFocus=document.activeElement;document.body.append(box);practiceFullscreen=box;document.documentElement.classList.add('ytmls-fullscreen-open');
 // Once it has opened (the artwork has flown in from the page), the page underneath, covered by it,
 // is not drawn (style.css, content-visibility): its styles were worked out again and again behind
 // the view (the lyrics panel follows the song there too), and scrolling the lyrics here stalled.
 box.stillTimer=setTimeout(()=>{if(practiceFullscreen===box&&!box.inert)document.documentElement.classList.add('ytmls-fullscreen-still');autoScrollUntil=performance.now()+400;},700);trackingDisplayResumedAt=performance.now();document.addEventListener('keydown',handlePracticeFullscreenSpace,true);document.addEventListener('keyup',handlePracticeFullscreenSpace,true);practiceFullSignature='';practiceFullIndex=-1;refreshPracticeFullscreen();box.tabIndex=-1;box.focus();
 box.resizeObserver=new ResizeObserver(()=>{if(practiceFullscreen===box){box.pendingFollow=true;syncPracticeFullscreenTracking();}});box.resizeObserver.observe(list);
 const pause=()=>{if(typeof cancelLyricsWave==='function')cancelLyricsWave(list,true);box.manualUntil=performance.now()+(STATE.manualScrollReturnMs||3500);box.pendingFollow=true;
  // Placed when browsing starts, not at each turn of the wheel (it measured the view every time).
  if(box.dataset.browsing!=='true'){box.dataset.browsing='true';placeReturn();}if(typeof restartReturnCountdown==='function')restartReturnCountdown(back.querySelector('.ytmls-return-ring'),STATE.manualScrollReturnMs||3500);};
 // Scrolled away from the current line: a button back to it, at once (it also comes back by itself
 // after the set time, as before).
 const back=document.createElement('button');back.type='button';back.className='ytmls-full-return';if(typeof createReturnRing==='function')back.append(createReturnRing());back.append('今の歌詞に戻る');
 back.addEventListener('click',()=>{box.manualUntil=0;box.pendingFollow=true;syncPracticeFullscreenTracking();
  // Before the first line (no current line to go to): back to the top.
  if(box.dataset.browsing==='true'){delete box.dataset.browsing;list.scrollTo({top:0,behavior:'smooth'});}
  box.focus({preventScroll:true});});
 // Top right, just left of 閉じる (centred on the same line), clear of the lyrics. It stays shown while
 // the lyrics are scrolled away; 閉じる itself shows only with the pointer near it.
 const placeReturn=()=>{const b=box.getBoundingClientRect(),dots=box.moreMenu?.querySelector(':scope > summary')?.getBoundingClientRect(),c=dots?.width?dots:close.getBoundingClientRect();if(!c.width)return;
  back.style.right=Math.round(b.right-c.left+10)+'px';back.style.left='auto';back.style.bottom='auto';
  back.style.top=Math.round(c.top-b.top+(c.height-back.offsetHeight)/2)+'px';};
 box.append(back);list.addEventListener('wheel',pause,{passive:true});list.addEventListener('touchmove',pause,{passive:true});list.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))pause();});
 box.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();if(box.moreMenu?.open){if(typeof closeMoreMenu==='function')closeMoreMenu(box.moreMenu);else box.moreMenu.open=false;box.moreMenu.querySelector(':scope > summary')?.focus();return;}closePracticeFullscreen();}else if(e.key==='Tab'){const buttons=[...box.querySelectorAll('button:not(:disabled)')];const first=buttons[0],last=buttons.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});

 // It fills the browser window, not the whole screen: in the browser's fullscreen, Chrome puts its
 // own "×" at the top whenever the mouse goes up there, and nothing in the page can hide it (F11
 // still makes the browser fullscreen). It fades in with a slight step forward: only opacity and
 // transform change, which the graphics card does on its own (it grew out of the "その他" button
 // before, by animating the clip of a window-sized layer and the background's blur, both drawn
 // again for every frame).
 if(playerFeedbackEnabled()){flyPracticeCover(box,true);box.animate([{opacity:0,transform:'scale(.985)'},{opacity:1,transform:'none'}],{duration:220,easing:'cubic-bezier(.2,.8,.3,1)'});}
}
// The song's artwork shown on the page now, to grow the fullscreen view's artwork out of (and to
// shrink it back into): the Now Playing page's large one, else the top bar's, else the player bar's.
function practiceCoverSource() {
 const picks=['ytmusic-player-page ytmusic-player #song-image img','.ytmls-am-lcd img.ytmls-am-art','ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image'];
 for(const selector of picks)for(const img of document.querySelectorAll(selector)){
  if(img.closest('#ytmls-fullscreen')||img.hidden||!img.complete||!img.naturalWidth||!(img.currentSrc||img.src))continue;
  const r=img.getBoundingClientRect();
  if(r.width<16||r.height<16||r.right<=0||r.bottom<=0||r.left>=innerWidth||r.top>=innerHeight)continue;
  const style=getComputedStyle(img);if(style.visibility==='hidden'||Number(style.opacity)===0)continue;
  return {img,rect:r,radius:parseFloat(style.borderTopLeftRadius)||0};
 }
 return null;
}
// Opening: a copy of the artwork flies from where it is on the page to the fullscreen view's large
// artwork and grows into it, while the view fades in around it. Closing: back the other way.
// Only transform and the corners move; the view's own artwork is hidden while the copy flies.
function flyPracticeCover(box,opening){
 // A flight still running (closed right after opening) stops first.
 box.coverFlight?.cancel();box.coverFlight=null;
 const cover=box.querySelector('.ytmls-full-now .ytmls-full-cover');
 if(!cover||cover.hidden||typeof cover.animate!=='function')return;
 const source=practiceCoverSource();if(!source)return;
 const to=cover.getBoundingClientRect();if(to.width<32||to.height<32)return;
 const from=source.rect,coverRadius=parseFloat(getComputedStyle(cover).borderTopLeftRadius)||14;
 const ghost=document.createElement('img');ghost.className='ytmls-full-cover-flight';ghost.alt='';ghost.setAttribute('aria-hidden','true');
 ghost.src=source.img.currentSrc||source.img.src;
 Object.assign(ghost.style,{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px'});
 const sx=from.width/to.width,sy=from.height/to.height;
 const small={transform:`translate(${from.left-to.left}px,${from.top-to.top}px) scale(${sx},${sy})`,borderRadius:`${source.radius/sx}px / ${source.radius/sy}px`,boxShadow:'0 0 0 rgb(0 0 0 / 0)'};
 const large={transform:'none',borderRadius:coverRadius+'px',boxShadow:'0 24px 60px rgb(0 0 0 / .5)'};
 document.body.append(ghost);
 cover.style.visibility='hidden';
 // Closing: the page's own artwork waits under the copy until it lands (else it shows twice).
 const landing=opening?null:source.img,landingWas=landing?.style.getPropertyValue('visibility')||'';
 if(landing)landing.style.visibility='hidden';
 // Its shadow too (a layer of its own behind the cover, apple-shell.css): it showed at the landing
 // place before the copy got there. It fades in once the copy has landed.
 const landingBox=landing?.closest('#song-image');landingBox?.setAttribute('data-ytmls-landing','');
 const flight=ghost.animate(opening?[small,large]:[large,small],
  {duration:opening?560:420,easing:opening?'cubic-bezier(.2,.9,.25,1.03)':'cubic-bezier(.4,0,.2,1)',fill:'forwards'});
 // The view's artwork comes back only when this flight is still the current one: one cancelled for
 // the closing flight settles a moment later and must not show it again under the closing copy.
 const done=()=>{ghost.remove();if(opening&&box.coverFlight===flight)cover.style.removeProperty('visibility');
  if(landing){if(landingWas)landing.style.visibility=landingWas;else landing.style.removeProperty('visibility');}
  landingBox?.removeAttribute('data-ytmls-landing');};
 box.coverFlight=flight;
 flight.finished.then(done,done);
}
// A song is loaded in the player (playing or paused), with lyrics or not.
function practiceHasSong() {
 return STATE.lines.length>0||Boolean(String(navigator.mediaSession?.metadata?.title||document.querySelector('ytmusic-player-bar .title')?.textContent||'').trim());
}
function updatePracticeFullscreenHeader(box) {
 // Runs on every refresh: YouTube Music often swaps the cover after the new lyrics are shown.
 // Without lyrics nothing was recorded for this song (or the last song's is still there): the
 // playing song's own, as the browser's media info or the player bar give it.
 let titleText=STATE.lastDisplayedTitle||'',artistText=STATE.lastDisplayedArtist||'';
 if(!STATE.lines.length){const media=navigator.mediaSession?.metadata;titleText=String(media?.title||document.querySelector('ytmusic-player-bar .title')?.textContent||'').trim();artistText=String(media?.artist||'').trim();}
 titleText=titleText||'歌詞';
 const heading=box.querySelector('.ytmls-full-head h1');
 // Another song (not the first fill): the title and artist come in from a little smaller, as the cover
 // crossfades, instead of switching in one frame.
 const titleChanged=heading.textContent!==titleText&&Boolean(heading.textContent);
 if(heading.textContent!==titleText)heading.textContent=titleText;
 const artist=box.querySelector('.ytmls-full-artist');
 if(artist.textContent!==artistText)artist.textContent=artistText;artist.hidden=!artistText;
 if(titleChanged&&playerFeedbackEnabled())for(const el of [heading,artist])if(typeof el.animate==='function')el.animate([{opacity:0,scale:'.96'},{opacity:1,scale:'1'}],{duration:460,easing:'cubic-bezier(.2,.8,.3,1)'});
 const image=document.querySelector('ytmusic-player-bar .thumbnail-image-wrapper img,ytmusic-player-bar img.image,ytmusic-player #song-image img');
 const base=image?.getAttribute('src')||image?.currentSrc||image?.src||'';const cover=box.querySelector('.ytmls-full-cover');
 // The same cover at 1200px (cover-sharpen.js; the player bar's is a small thumbnail shown large), or
 // the picture as it is when there is no larger one or it does not load.
 const large=typeof largeCoverUrl==='function'?largeCoverUrl(base):'';
 if(cover.dataset.base!==base){cover.dataset.base=base;const old=cover.getAttribute('src');if(base){cover.onerror=large?()=>{cover.onerror=null;if(cover.dataset.base===base)cover.src=base;}:null;cover.src=large||base;globalThis.ytmlsCrossfadeImage?.(cover,old);
  // With the crossfade, a short grow from 96% (scale: added to the pause's transform, not replacing it).
  if(old&&playerFeedbackEnabled()&&typeof cover.animate==='function')cover.animate([{scale:'.96'},{scale:'1'}],{duration:520,easing:'cubic-bezier(.2,.8,.3,1)'});}else cover.removeAttribute('src');}
 const src=base;
 if(cover.hidden!==!src)cover.hidden=!src;
}
// A new song: the last song's lyrics drift up a little and fade (as the artwork crossfades, about
// the same time), while the new ones rise in from below (staggerLyricsIn). The old lines are moved
// into a copy of the list laid exactly over it, so the list itself is free for the new song at once.
const PRACTICE_LEAVE_MS=420;
function markPracticeShownLine(box,list){
 const shown=box.shownIndex;
 if(!Number.isInteger(shown)||shown<0||!list.children[shown])return;
 for(let i=0;i<list.children.length;i++){const row=list.children[i],distance=Math.abs(i-shown);row.classList.toggle('active',i===shown);row.classList.toggle('ytmls-active',i===shown);row.classList.toggle('ytmls-near',distance===1);row.classList.toggle('ytmls-middle',distance===2);row.classList.toggle('ytmls-upcoming',i>shown);}
}
function leavePracticeLyrics(box,list){
 if(!list.querySelector(':scope > .ytmls-full-line')||typeof list.animate!=='function'||typeof playerFeedbackEnabled!=='function'||!playerFeedbackEnabled())return false;
 box.querySelectorAll(':scope > .ytmls-full-list-leaving').forEach(old=>old.remove());
 const boxRect=box.getBoundingClientRect(),rect=list.getBoundingClientRect();
 if(!rect.height)return false;
 const style=getComputedStyle(list),ghost=document.createElement('div');
 // As faint as the list was (the outro dims the list itself, which the copy is not).
 const from=Number.parseFloat(style.opacity);const opacity=Number.isFinite(from)?from:1;
 ghost.className='ytmls-full-list-leaving';ghost.setAttribute('aria-hidden','true');ghost.inert=true;
 Object.assign(ghost.style,{left:(rect.left-boxRect.left)+'px',top:(rect.top-boxRect.top)+'px',width:rect.width+'px',height:rect.height+'px',
  padding:style.padding,textAlign:style.textAlign,maskImage:style.maskImage,webkitMaskImage:style.webkitMaskImage});
 const top=list.scrollTop;
 // The current line as last shown (the song change can clear it a moment before the lines leave).
 if(!list.querySelector(':scope > .active'))markPracticeShownLine(box,list);
 ghost.append(...list.childNodes);
 box.append(ghost);ghost.scrollTop=top;
 const leave=ghost.animate([{transform:'translateY(0)',opacity},{transform:'translateY(-12px)',opacity:0}],{duration:PRACTICE_LEAVE_MS,easing:'cubic-bezier(.4,0,.6,1)',fill:'forwards'});
 const done=()=>ghost.remove();leave.finished.then(done,done);
 return true;
}
// Moving between the two layouts (lyrics on the right / no lyrics, all in the middle): the artwork,
// title and controls glide from where they were to where they go (measured before and after the
// change, then moved back and let go), instead of jumping. Not when the view has just opened (the
// first layout), nor with motion off.
function setPracticeNoLyrics(box,value,list){
 if(box.dataset.noLyrics===value)return;
 const now=box.querySelector('.ytmls-full-now');
 const glide=box.dataset.noLyrics!==undefined&&typeof now?.animate==='function'&&typeof playerFeedbackEnabled==='function'&&playerFeedbackEnabled();
 const before=glide?now.getBoundingClientRect():null;
 box.dataset.noLyrics=value;
 if(!before?.width)return;
 const after=now.getBoundingClientRect();
 if(!after.width)return;
 const dx=before.left-after.left,dy=before.top-after.top,scale=before.width/after.width;
 if(Math.abs(dx)<1&&Math.abs(dy)<1&&Math.abs(scale-1)<.01)return;
 const easing=typeof glassMorphEasing==='function'?glassMorphEasing():'cubic-bezier(.2,.9,.25,1.02)';
 now.animate([{transformOrigin:'0 0',transform:`translate(${dx}px,${dy}px) scale(${scale})`},{transformOrigin:'0 0',transform:'none'}],{duration:640,easing});
 // The note under it (no lyrics) comes in as the move ends.
 if(value==='true'&&typeof list?.animate==='function')list.animate([{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'}],{duration:420,delay:360,easing:'ease-out',fill:'backwards'});
}
function refreshPracticeFullscreen() {
 const box=practiceFullscreen;if(!box || box.inert)return;if(!STATE.enabled){closePracticeFullscreen(false);return;}
 paintPracticeBackground(box);updatePracticeFullscreenHeader(box);
 const sig=[STATE.displayedVideoId,STATE.activeCandidateId,practiceExtrasGeneration,STATE.lines.length,STATE.lines.length?'':(STATE.isSearching?'searching':STATE.statusText||'')].join(':');const list=box.querySelector('.ytmls-full-list');
 if(sig!==practiceFullSignature){practiceFullSignature=sig;practiceFullIndex=-1;const restoreFocus=list.contains(document.activeElement);
  // The song changed (another song, or its lyrics cleared while the next ones are looked for): the
  // old lines leave with a drift up. Not for other lyrics of the same song or a translation added.
  const songChanged=box.renderedLines?.length>0&&STATE.lines!==box.renderedLines&&(!STATE.lines.length||STATE.displayedVideoId!==box.renderedVideoId);
  const left=songChanged&&!restoreFocus&&leavePracticeLyrics(box,list);
  if(STATE.lines!==box.renderedLines)box.shownIndex=-1;box.renderedLines=STATE.lines;box.renderedVideoId=STATE.displayedVideoId;
  // Lyrics that come back after leaving (looked for again) rise in too.
  if(left)box.staggeredFor=null;
  list.replaceChildren();if(restoreFocus)box.focus({preventScroll:true});const renderedId=STATE.displayedVideoId,renderedLines=STATE.lines;for(let i=0;i<STATE.lines.length;i++){const b=document.createElement('button');b.className='ytmls-full-line ytmls-line';b.append(...[...(listEl?.children[i]?.childNodes||[])].map(x=>x.cloneNode(true)));if(!b.childNodes.length)b.textContent=STATE.lines[i].text;b.addEventListener('keydown',e=>handlePracticeLineKey(e,renderedId,renderedLines,b));b.addEventListener('click',()=>{if(practiceCurrent(renderedId,renderedLines)){box.manualUntil=0;box.pendingFollow=true;practiceSeek(i);}});list.append(b);}
  if(!STATE.lines.length){const empty=document.createElement('div');empty.className='ytmls-full-empty';const main=document.createElement('p');main.className='ytmls-full-empty-main';const sub=document.createElement('p');sub.className='ytmls-full-empty-sub';
   if(STATE.isSearching){main.textContent='歌詞を探しています…';sub.textContent='';}else{main.textContent='この曲の歌詞はありません';sub.textContent=STATE.statusText||'同期歌詞が見つかりませんでした';}
   sub.hidden=!sub.textContent;empty.append(main,sub);list.append(empty);
   // After the old lyrics left: the note rises in from below as the new lyrics would.
   if(left&&typeof empty.animate==='function')empty.animate([{transform:'translateY(16px)',opacity:0},{transform:'none',opacity:1}],{duration:520,delay:PRACTICE_LEAVE_MS*.5,easing:'cubic-bezier(.2,.8,.3,1)',fill:'backwards'});}
  // No lyrics found for this song (not while they are looked for): the artwork, title and controls
  // move to the middle of the screen, with a quiet note under them (apple-shell.css data-no-lyrics).
  setPracticeNoLyrics(box,String(!STATE.lines.length&&!STATE.isSearching),list);
  // The same lines drawn again after the next song started (their look is kept until they leave).
  if(STATE.lines.length&&STATE.lines===box.renderedLines&&practiceVideoId()!==box.renderedVideoId)markPracticeShownLine(box,list);
  // On opening and with each new song's lyrics (not when the same lines are drawn again).
  if(STATE.lines.length&&box.staggeredFor!==renderedId){box.staggeredFor=renderedId;if(typeof staggerLyricsIn==='function')staggerLyricsIn(list);}}
 syncPracticeFullscreenTracking();
}
// A row's words, kept until the row is drawn again (its words are then new elements).
const practiceWordCache=new WeakMap();
function practiceRowWords(row){
 let words=practiceWordCache.get(row);
 if(!words||(words.length&&(!words[0].isConnected||words[0].parentNode&&!row.contains(words[0])))){words=row.querySelectorAll('.ytmls-word');practiceWordCache.set(row,words);}
 return words;
}
function syncPracticeFullscreenTracking() {
 const box=practiceFullscreen;if(!box)return;
 // Looked up once (it was searched for at every frame).
 if(!box.fullList?.isConnected)box.fullList=box.querySelector('.ytmls-full-list');
 const list=box.fullList;
 // The next song has started but its lyrics have not replaced these yet: they keep the look they
 // had (the blur, the current line) until they leave, instead of all lighting up for a moment.
 // Without lyrics there is nothing to follow, and the view keeps its look too: the old lines, moved
 // out to leave, take theirs from it (the blur and dimming are set on the view).
 // The outro dimming is the one exception: it is set on the list, which now holds the note for the
 // next song (この曲の歌詞はありません showed faint when the last song ended in its outro).
 // The next-song card still comes in (outro-next.js, the last 20 s of a song without lyrics): opened
 // during it, the view got none.
 if(STATE.enabled&&!STATE.lines.length){if(box.dataset.outro!=='false')box.dataset.outro='false';if(STATE.lyricsOutro&&typeof placeOutroNextCards==='function')placeOutroNextCards();return;}
 if(STATE.enabled&&box.renderedLines===STATE.lines&&box.renderedVideoId&&practiceVideoId()!==box.renderedVideoId)return;
 const tracking=practiceCurrent(STATE.displayedVideoId);
 // Written only when they change (an attribute written at every frame, even unchanged, is work for
 // the browser's style checks).
 const mark=(name,value)=>{if(box.dataset[name]!==value)box.dataset[name]=value;};
 mark('wordTracking',tracking?'silky':'off');mark('wordGlow',STATE.wordGlow===false?'off':'on');mark('trackingMode',tracking?'auto':'off');
 const index=tracking?STATE.currentIndex:-1,changed=index!==practiceFullIndex;
 if(index>=0)box.shownIndex=index;
 mark('focusFade',tracking&&index>=0&&STATE.focusFade!==false?'on':'off');
 const outro=tracking&&STATE.lyricsOutro?'true':'false';if(box.dataset.outro!==outro)box.dataset.outro=outro;
 if(outro==='true'&&typeof placeOutroNextCards==='function')placeOutroNextCards();
 // Leaving a line (or jumping back): its word glow and the in-between lines' sung words cleared, as in the panel.
 if(changed&&(STATE.syncLevel==='word'||STATE.syncLevel==='syllable')&&typeof clearWordStates==='function')clearWordStates(list.children,practiceFullIndex,index);
 if(changed){practiceFullIndex=index;for(let i=0;i<list.children.length;i++){list.children[i].classList.toggle('active',i===index);list.children[i].classList.toggle('ytmls-active',i===index);const distance=index>=0?Math.abs(i-index):999;list.children[i].classList.toggle('ytmls-near',distance===1);list.children[i].classList.toggle('ytmls-middle',distance===2);list.children[i].classList.toggle('ytmls-upcoming',index>=0&&i>index);}box.pendingFollow=true;}
 const row=list.children[index],original=listEl?.children[index];
 if(row&&original){
  // The words of both rows, looked up once per row (it searched both rows at every frame).
  const source=practiceRowWords(original),target=practiceRowWords(row);
  for(let i=0;i<source.length&&i<target.length;i++){const word=source[i],copy=target[i];if(copy.className!==word.className)copy.className=word.className;const css=word.style.cssText;if(copy.style.cssText!==css)copy.style.cssText=css;}
  // A line timed by the line: how far its text has filled (tracking.js updateLineFill).
  const fill=original.firstElementChild,fillCopy=row.firstElementChild;
  if(fill?.classList.contains('ytmls-line-text')&&fillCopy?.classList.contains('ytmls-line-text')){
   if(fillCopy.style.cssText!==fill.style.cssText)fillCopy.style.cssText=fill.style.cssText;
   const filling=fill.classList.contains('ytmls-filling');if(fillCopy.classList.contains('ytmls-filling')!==filling)fillCopy.classList.toggle('ytmls-filling',filling);
   // With furigana the fill is on the pieces (only the one it is passing changes).
   if(fill.dataset.readingParts==='true')for(let i=0;i<fill.children.length&&i<fillCopy.children.length;i++){const value=fill.children[i].ytmlsFill,copy=fillCopy.children[i];if(value&&copy.ytmlsFill!==value){copy.ytmlsFill=value;copy.style.setProperty('--ytmls-word-progress',value);}}
  }
 }
 // The lines left behind lose their fill (the copies were made while one was being sung).
 if(changed)for(const box of list.querySelectorAll('.ytmls-line-text.ytmls-filling'))if(box.parentElement!==list.children[index]){box.removeAttribute('style');box.classList.remove('ytmls-filling');for(const part of box.children){part.ytmlsFill='';part.style?.removeProperty('--ytmls-word-progress');}}
 if(tracking&&row&&box.pendingFollow&&performance.now()>=(box.manualUntil||0)){
  const rect=list.getBoundingClientRect(),lineRect=row.getBoundingClientRect();
  const top=Math.max(0,list.scrollTop+lineRect.top-(typeof lyricsWaveOffset==='function'?lyricsWaveOffset(row):0)-rect.top+lineRect.height/2-list.clientHeight*(STATE.trackingPosition||30)/100);
  const smooth=changed&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  cancelAnimationFrame(box.scrollFrame||0);box.scrollFrame=0;
  delete box.dataset.browsing;
  // Apple Music-style wave (each line on its own spring); otherwise the older whole-list move.
  const waved=smooth&&typeof lyricsWaveScroll==='function'&&lyricsWaveScroll(list,row,Math.min(top,Math.max(0,list.scrollHeight-list.clientHeight)));
  if(waved);
  else if(smooth&&typeof lyricsScrollEase==='function')animateFullscreenScroll(box,list,top);
  else{if(typeof cancelLyricsWave==='function')cancelLyricsWave(list);list.scrollTo({top,behavior:'instant'});}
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
// This song's display, right in the その他 menu (it used to be a pane of its own): ふりがな, カタカナ
// 読み, ローマ字 and 和訳 (a Japanese translation under each line of foreign lyrics) as switch rows,
// saved for this song only, and 共通設定に戻す while it has its own.
const PRACTICE_MENU_SWITCHES=[['ふりがな','readingJapanese','kana'],['カタカナ読み','readingEnglish','katakana'],['ローマ字','showRomaji','romaji'],['和訳','showTranslation','translate']];
// Settings the settings page never turns off for every song (ローマ字 is set only here; 和訳 there is
// an "on for every song", which each song can still turn off): their switches always work.
const PRACTICE_SONG_ONLY=['showRomaji','showTranslation'];
// Whether this song's own value shows anything other than the common settings would. A switch put
// back to the common value is no longer this song's own: it is not saved, and the reset row goes.
function practiceSettingDiffers(key,value){
 if(key==='fontSize')return Boolean(practiceGlobal.fontSizePerSong)&&Number(value)!==Number(practiceGlobal.fontSize);
 // A reading switched off in the settings is off for every song whatever the song says.
 if(key==='readingJapanese'||key==='readingEnglish')return practiceGlobal[key]!==false&&value===false;
 if(key==='showRomaji')return value===true;
 if(key==='showTranslation')return Boolean(value)!==(practiceGlobal.showTranslation===true);
 return true;
}
function savePracticeMenuSetting(key,value){
 const id=practiceVideoId();if(!practiceCurrent(id)||!practiceLocalReady||!practiceSyncReady)return;
 const metadata={title:STATE.lastDisplayedTitle||'',artist:STATE.lastDisplayedArtist||''};
 // Shown at once and kept until its save is done (the menu is redrawn from the saved settings every
 // 300ms: in between, the switch went back to the old side for a moment).
 if(key!==null)practicePendingSettings[id]={...(practicePendingSettings[id]||{}),[key]:value};
 const settle=()=>{const pending=practicePendingSettings[id];if(key===null||!pending||pending[key]!==value)return;delete pending[key];if(!Object.keys(pending).length)delete practicePendingSettings[id];};
 void queuePracticeSettingsSave(()=>{const entry=practiceEntry(id);
  if(key===null){const next={...entry,...metadata};delete next.settings;return savePracticeEntry(id,next);}
  const settings={...(entry.settings||{}),[key]:value};
  if(!practiceSettingDiffers(key,value))delete settings[key];
  const next={...entry,...metadata,settings};
  if(!Object.keys(settings).length)delete next.settings;
  return savePracticeEntry(id,next);
 }).catch(e=>{if(typeof reportSaveError==='function')reportSaveError(e);}).finally(()=>{settle();if(typeof lyricsToolsEl!=='undefined')ensurePracticeControls();});
}
function ensurePracticeControls() {
 const menu=lyricsToolsEl?.querySelector('.ytmls-more-menu');if(!menu)return;
 const group = menu.querySelector('#ytmls-practice-controls');
 if (!group) return;
 if (!group.querySelector('button')) {
  practiceButton(group,'全画面で表示',()=>{const details=menu.closest('details');if(details)closeMoreMenu(details);openPracticeFullscreen();}).dataset.icon='expand';
  for(const [label,key,icon] of PRACTICE_MENU_SWITCHES){
   const row=practiceButton(group,'',()=>{
    if(row.disabled)return;
    const on=row.getAttribute('aria-checked')!=='true';
    savePracticeMenuSetting(key,on);row.setAttribute('aria-checked',String(on));
    // 和訳 on: from this click, the translator can get its language ready (a download the first time).
    if(key==='showTranslation'&&on)void startLyricsTranslationFromClick(STATE.lines);
   });
   // Like the items in Apple's menus: a ✓ at the right end while it is on (no switch).
   row.classList.add('ytmls-menu-switch-row');row.dataset.icon=icon;row.dataset.setting=key;row.setAttribute('role','checkbox');
   const name=document.createElement('span');name.className='ytmls-menu-name';name.textContent=label;
   const check=document.createElement('span');check.className='ytmls-menu-check';check.setAttribute('aria-hidden','true');
   row.append(name,check);
  }
  const reset=practiceButton(group,'この曲の表示を共通設定に戻す',()=>savePracticeMenuSetting(null));
  reset.classList.add('ytmls-menu-reset');reset.dataset.icon='reset';
  // No "only after loading" line under it (helpful-ui.js): that line coming and going changed the size too.
  reset.dataset.noHint='true';
 }
 const available=practiceCurrent(STATE.displayedVideoId)&&STATE.lines.length>0;
 const ready=available&&practiceLocalReady&&practiceSyncReady;
 const own=practiceEntry(practiceVideoId()).settings||{};
 const prefs={...practiceGlobal,...own,...(practicePendingSettings[practiceVideoId()]||{})};
 for(const button of group.querySelectorAll(':scope > button')){
  const key=button.dataset.setting;
  // 全画面で表示 also without lyrics (only the reset needs this song's lyrics and settings loaded).
  if(!key){button.disabled=button.classList.contains('ytmls-menu-reset')?!ready:!(STATE.enabled&&practiceHasSong());continue;}
  // A reading switched off in the settings is off for every song.
  const globallyOff=!PRACTICE_SONG_ONLY.includes(key)&&practiceGlobal[key]===false;
  button.disabled=!ready||globallyOff;
  const checked=String(!globallyOff&&Boolean(prefs[key]));
  if(button.getAttribute('aria-checked')!==checked)button.setAttribute('aria-checked',checked);
  const note=globallyOff?'設定画面でOFFになっています':key==='showTranslation'?'外国語の歌詞の下に日本語訳（ブラウザー内蔵の翻訳。この曲だけに保存）':'この曲だけに保存';
  if(button.getAttribute('aria-description')!==note)button.setAttribute('aria-description',note);
 }
 const reset=group.querySelector('.ytmls-menu-reset');
 // (Only for what this song has of its own that is in use: its size only while sizes are per song.)
 // Always there, so turning a switch on or off never changes the menu's size (it came and went, and the
 // menu grew and shrank by a row); faded and not pressable while nothing of this song's own differs
 // from the common settings (a switch turned on and off again leaves nothing to put back).
 if(reset){const mine={...own,...(practicePendingSettings[practiceVideoId()]||{})};const nothing=!Object.entries(mine).some(([key,value])=>practiceSettingDiffers(key,value));if(reset.hidden)reset.hidden=false;const off=!ready||nothing;if(reset.disabled!==off)reset.disabled=off;}
}
// ---------- 全画面の「…」メニュー ----------
// The lyrics panel's own "…" menu, moved into the fullscreen view's top right (left of 閉じる) while it
// is open and put back when it closes, so every switch in it works as it does by the panel. What
// works in place stays (ふりがな, カタカナ読み, ローマ字, 和訳, 歌詞を読み込み直す, 診断情報); what opens a
// pane or a window outside the view (the 歌詞の検索・編集 group, タイミング調整, 設定) closes the view
// first and then opens it by the panel. 全画面で表示 and A・A・A (the view has its own A−/A+) are
// hidden there (style.css).
function adoptPracticeMoreMenu(box, corner, close) {
 const more = typeof lyricsToolsEl !== 'undefined' && lyricsToolsEl ? lyricsToolsEl.querySelector?.('#ytmls-more') : null;
 if (!more || !corner?.insertBefore) return;
 more.open = false;
 box.moreHome = {parent: more.parentNode, next: more.nextSibling};
 box.moreMenu = more;
 corner.insertBefore(more, close);
 more.addEventListener('click', practiceMenuLeave, true);
 more.addEventListener('toggle', fitPracticeMoreMenu);
}
function returnPracticeMoreMenu(box) {
 const more = box?.moreMenu, home = box?.moreHome;
 if (!more || !home) return;
 box.moreMenu = null; box.moreHome = null;
 more.open = false;
 delete more.dataset.closing;
 more.removeEventListener('click', practiceMenuLeave, true);
 more.removeEventListener('toggle', fitPracticeMoreMenu);
 more.querySelector('.ytmls-more-menu')?.style.removeProperty('max-height');
 // Back where it was, also while the panel is off the page (opened from 次のコンテンツ: the panel
 // waits off the page then, and the menu was left in the closed view and lost).
 const parent = home.parent || (typeof lyricsToolsEl !== 'undefined' ? lyricsToolsEl : null);
 if (parent) parent.insertBefore(more, home.next?.parentNode === parent ? home.next : null);
}
// As tall as the screen leaves below the button (the panel it is measured by otherwise is not drawn).
function fitPracticeMoreMenu(event) {
 const more = event.currentTarget, menu = more?.querySelector('.ytmls-more-menu');
 if (!more?.open || !menu) return;
 menu.style.maxHeight = Math.max(160, Math.floor(innerHeight - more.getBoundingClientRect().bottom - 24)) + 'px';
 if (typeof packMoreMenu === 'function') packMoreMenu(menu);
}
function practiceMenuLeave(event) {
 const button = event.target?.closest?.('button');
 if (!button || button.disabled) return;
 const timing = typeof trackTimingButtonEl !== 'undefined' ? trackTimingButtonEl : null;
 if (!button.closest('#ytmls-lyrics-menu') && button.id !== 'ytmls-open-settings' && button !== timing) return;
 event.preventDefault();
 event.stopImmediatePropagation();
 closePracticeFullscreen(false);
 // Once the page is drawn again, the same button by the panel (its pane opens there). Opened from
 // 次のコンテンツ, the panel is off the page: the lyrics tab is opened first, and the button pressed
 // once the panel is in place (up to about 3 seconds).
 const panelShown = () => typeof panelEl !== 'undefined' && panelEl?.isConnected;
 if (!panelShown() && typeof clickLyricsTab === 'function' && typeof findLyricsTabButton === 'function') clickLyricsTab(findLyricsTabButton());
 let tries = 0;
 const press = () => {
  if (panelShown() || tries++ > 20) { if (button.isConnected && panelShown()) button.click(); return; }
  setTimeout(press, 150);
 };
 requestAnimationFrame(() => requestAnimationFrame(press));
}

// ---------- ジャケットを押すと全画面の歌詞 ----------
// On the Now Playing page, pressing the large cover (song mode, not the video) opens the fullscreen
// lyrics, growing out of the cover as from the menu. Judged by where it was pressed (inside the
// cover's box), so a layer YouTube Music may lay over the cover does not stop it. The pointer shows
// a magnifier there (apple-shell.css, data-ytmls-cover-lyrics).
function practiceCoverAt(event) {
 const art = document.querySelector('ytmusic-player-page ytmusic-player:not([video-mode]) #song-image');
 if (!art || !event.target?.closest?.('ytmusic-player-page ytmusic-player')) return null;
 const r = art.getBoundingClientRect();
 return r.width > 40 && event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom ? art : null;
}
// On the window, ahead of everything on the document: Music Glass (music-glass.js) stops clicks on the
// cover there so YouTube Music does not act on them, and which of the two came first depended on the
// order the scripts loaded in.
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('click', event => {
 if (event.button !== 0 || !STATE.enabled || practiceFullscreen || event.defaultPrevented) return;
 const layout = document.querySelector('ytmusic-app-layout');
 if (layout && (!layout.hasAttribute('player-page-open') || layout.hasAttribute('player-fullscreened'))) return;
 if (!practiceCoverAt(event)) return;
 event.preventDefault();
 event.stopPropagation();
 openPracticeFullscreen();
}, true);
function practiceTick() {
 const coverLyrics = String(Boolean(STATE.enabled)), rootData = document.documentElement?.dataset;
 if (rootData && rootData.ytmlsCoverLyrics !== coverLyrics) rootData.ytmlsCoverLyrics = coverLyrics;
 reportPracticeLoadError();applyPracticePrefs();ensurePracticeControls();if(typeof ensureEnhancementControls === "function")ensureEnhancementControls();refreshPracticeFullscreen();
}
// ---------- 歌詞の行の時刻 ----------
// With the mouse resting on a lyric line (the panel or fullscreen), the time it jumps to shows small
// and faint at its top left (style.css: shown after a moment, so moving across the lines stays
// quiet). Worked out when the pointer arrives, with the timing adjustment, as a click would seek.
function lyricLineTimeLabel(seconds){const s=Math.max(0,Math.floor(seconds));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;}
document.addEventListener?.('pointerover',event=>{
 if(event.pointerType&&event.pointerType!=='mouse')return;
 const row=event.target?.closest?.('#ytmls-panel .ytmls-line, #ytmls-fullscreen .ytmls-full-line');
 if(!row||row.contains(event.relatedTarget))return;
 const full=row.classList.contains('ytmls-full-line');
 const index=full?Array.prototype.indexOf.call(row.parentElement?.children||[],row):Number(row.dataset.index);
 // Fullscreen: only while its lines are this song's (just after a song change the last song's can
 // still be on screen, and a click on them does not seek).
 const current=!full||(row.parentElement?.classList.contains('ytmls-full-list')&&typeof practiceFullscreen!=='undefined'&&practiceFullscreen?.renderedLines===STATE.lines&&practiceCurrent(STATE.displayedVideoId));
 const line=STATE.enabled&&STATE.hasSync&&current?STATE.lines[index]:null;
 let label='';
 if(line&&Number.isFinite(Number(line.time))){
  let time=Number(line.time);
  try{const duration=getAuthoritativeDuration(getVideoElement());time=playbackTimeForLyricsTime(time,duration);if(Number.isFinite(duration)&&duration>0)time=Math.min(time,duration);}catch(_){}
  if(Number.isFinite(time))label=lyricLineTimeLabel(time);
 }
 if(label){if(row.dataset.time!==label)row.dataset.time=label;}
 else if(row.dataset.time)delete row.dataset.time;
},true);
