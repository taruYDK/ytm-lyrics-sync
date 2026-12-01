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
 practiceButton(p.body,'共通設定に戻す',()=>{
  if(!practiceGuard(p))return;
  const version=++revision;p.status.textContent='保存中…';
  void queuePracticeSettingsSave(()=>{const entry={...practiceEntry(p.id),...metadata};delete entry.settings;return savePracticeEntry(p.id,entry);}).then(()=>{
   if(version!==revision||!p.body.isConnected||!practiceCurrent(p.id,p.lines))return;
   const restored=editingPrefs();size.value=String(restored.fontSize);ja.checked=restored.readingJapanese;en.checked=restored.readingEnglish;ro.checked=Boolean(restored.showRomaji);report(version,'共通の表示設定に戻しました');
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
 practiceFullSignature='';scheduleTrackingRealignment();
}
// While the fullscreen lyrics cover the window, the page under them is not drawn at all
// (content-visibility: hidden on everything else in <body>): YouTube Music's pages have thousands of
// parts whose styles and layout the browser otherwise kept working out for every frame. The parts
// and their data stay (the queue is still read). Back as soon as they start to close, so the page
// is there while they shrink or fade away.
function hidePageBehindFullscreen(box, hide) {
 if (hide && (practiceFullscreen !== box || box.inert)) return;
 document.documentElement.classList.toggle('ytmls-full-open', Boolean(hide));
}
function closePracticeFullscreen(animate = true) {
 const box = practiceFullscreen;
 if (!box || box.inert) return;
 hidePageBehindFullscreen(box, false);
 // The lyrics tab was not drawn meanwhile: line it up with the current line again.
 if (typeof scheduleTrackingRealignment === 'function') scheduleTrackingRealignment();
 box.inert = true;
 document.removeEventListener('keydown', handlePracticeFullscreenSpace, true);
 document.removeEventListener('keyup', handlePracticeFullscreenSpace, true);
 clearTimeout(box.closeTimer);
 box.resizeObserver?.disconnect();
 cancelAnimationFrame(box.nowFrame||0); clearTimeout(box.nowTimer||0);
 const finish = () => {
  practiceFullscreen = null;
  // Opened with the Now Playing page: close that too.
  if (box.dataset.auto === 'true' && playerPageIsOpen()) {
   const toggle = document.querySelector('ytmusic-player-bar .toggle-player-page-button');
   (toggle?.querySelector('button') || toggle)?.click();
   setTimeout(() => { if (!practiceFullscreen && playerPageIsOpen()) try { toggle?.dispatchEvent(new CustomEvent('tap', {bubbles: true, cancelable: true, composed: true})); } catch (_) {} }, 600);
  }
  const exiting = document.fullscreenElement === box ? document.exitFullscreen() : Promise.resolve();
  box.remove();
  void exiting.catch(() => {}).finally(() => {
   if (!practiceFullscreen && box.returnFocus?.isConnected) box.returnFocus.focus();
  });
 };
 if (animate === false || !playerFeedbackEnabled()) { finish(); return; }
 box.backgroundMotion?.cancel();
 // Shrink back into the button it was opened from (after leaving browser fullscreen, so the
 // button is where it will be on the page again).
 const opener = box.openedFrom;
 if (opener?.isConnected && typeof glassMorph === 'function') {
  const leaving = document.fullscreenElement === box ? document.exitFullscreen().catch(() => {}) : Promise.resolve();
  void leaving.then(() => new Promise(resolve => requestAnimationFrame(resolve))).then(() => {
   if (!opener.isConnected || !opener.getClientRects().length) { finish(); return; }
   glassMorph(box, opener, {closing: true, onDone: finish});
  });
  return;
 }
 const canvas = box.querySelector('canvas');
 const blur = getComputedStyle(canvas).filter;
 canvas.animate([{filter:blur},{filter:'blur(0px)'}], {duration:220,easing:'ease-in',fill:'forwards'});
 box.animate([{opacity:1},{opacity:0}], {duration:220,easing:'ease-in',fill:'forwards'}).finished.then(finish,finish);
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
function openPracticeFullscreen(options = {}) {
 if (!STATE.enabled || !STATE.lines.length || practiceFullscreen) return;
 const box=document.createElement('div');if(options.auto===true)box.dataset.auto='true';box.id='ytmls-fullscreen';box.setAttribute('role','dialog');box.setAttribute('aria-label','全画面歌詞');box.setAttribute('aria-modal','true');
 const canvas=document.createElement('canvas');canvas.width=96;canvas.height=96;canvas.className='ytmls-full-backdrop';box.append(canvas);
 const haze=document.createElement('div');haze.className='music-glass-aurora ytmls-full-aurora';haze.setAttribute('aria-hidden','true');box.append(haze);
 const corner=document.createElement('div');corner.className='ytmls-full-corner';box.append(corner);const close=practiceButton(corner,'全画面を閉じる',closePracticeFullscreen);close.className='ytmls-full-close';box.classList.add('ytmls-full-intro');box.closeTimer=setTimeout(()=>{if(practiceFullscreen===box)box.classList.remove('ytmls-full-intro');},3000);
 const toolbar = document.createElement('div');
 toolbar.className = 'ytmls-full-size';
 const sizeControls = document.createElement('div');
 sizeControls.className = 'ytmls-full-group';
 sizeControls.setAttribute('role', 'group');
 sizeControls.setAttribute('aria-label', '歌詞の文字サイズ');
 const alignControls = document.createElement('div');
 alignControls.className = 'ytmls-full-group';
 alignControls.setAttribute('role', 'group');
 alignControls.setAttribute('aria-label', '歌詞の位置');
 toolbar.append(sizeControls, alignControls);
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
 smaller.setAttribute('aria-label', '歌詞の文字を小さくする');
 larger.setAttribute('aria-label', '歌詞の文字を大きくする');
 // Left or centered lyrics; the choice is shared across tabs and kept in backups.
 const setAlign = value => {
  box.dataset.align = value;
  alignLeft.setAttribute('aria-pressed', String(value === 'left'));
  alignCenter.setAttribute('aria-pressed', String(value === 'center'));
 };
 const chooseAlign = value => {
  box.alignChosen = true;
  setAlign(value);
  box.pendingFollow = true; syncPracticeFullscreenTracking();
  try { chrome.storage.sync.set({fullscreenAlign:value}, () => { void chrome.runtime.lastError; }); } catch (_) {}
 };
 const alignLeft = practiceButton(alignControls, '左', () => chooseAlign('left'));
 const alignCenter = practiceButton(alignControls, '中央', () => chooseAlign('center'));
 alignLeft.setAttribute('aria-label', '歌詞を左寄せで表示');
 alignCenter.setAttribute('aria-label', '歌詞を中央寄せで表示');
 setAlign('left');
 try { chrome.storage.sync.get({fullscreenAlign:'left'}, data => { if (!chrome.runtime.lastError && practiceFullscreen === box && !box.alignChosen) setAlign(data.fullscreenAlign === 'center' ? 'center' : 'left'); }); } catch (_) {}
 // Header: small cover, title and artist (kept in step with the song in refreshPracticeFullscreen).
 const head=document.createElement('header');head.className='ytmls-full-head';
 const cover=document.createElement('img');cover.className='ytmls-full-cover';cover.alt='';cover.decoding='async';
 const meta=document.createElement('div');meta.className='ytmls-full-meta';
 const title=document.createElement('h1');const artist=document.createElement('p');artist.className='ytmls-full-artist';
 meta.append(title,artist);head.append(cover,meta);box.append(head);updatePracticeFullscreenHeader(box);const list=document.createElement('div');list.className='ytmls-full-list';box.append(list);
 if(typeof buildFullscreenNowPlaying==='function')buildFullscreenNowPlaying(box);
 box.returnFocus=document.activeElement;document.body.append(box);practiceFullscreen=box;trackingDisplayResumedAt=performance.now();document.addEventListener('keydown',handlePracticeFullscreenSpace,true);document.addEventListener('keyup',handlePracticeFullscreenSpace,true);practiceFullSignature='';practiceFullIndex=-1;refreshPracticeFullscreen();box.tabIndex=-1;box.focus();
 box.resizeObserver=new ResizeObserver(()=>{if(practiceFullscreen===box){box.pendingFollow=true;syncPracticeFullscreenTracking();}});box.resizeObserver.observe(list);
 const pause=()=>{box.manualUntil=performance.now()+(STATE.manualScrollReturnMs||3500);box.pendingFollow=true;box.dataset.browsing='true';};list.addEventListener('wheel',pause,{passive:true});list.addEventListener('touchmove',pause,{passive:true});list.addEventListener('keydown',e=>{if(['ArrowUp','ArrowDown','PageUp','PageDown','Home','End'].includes(e.key))pause();});
 box.addEventListener('keydown',e=>{if(e.key==='Escape'){e.stopPropagation();closePracticeFullscreen();}else if(e.key==='Tab'){const buttons=[...box.querySelectorAll('button:not(:disabled)')];const first=buttons[0],last=buttons.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}});

 if (playerFeedbackEnabled()) {
  box.backgroundMotion = canvas.animate(
    [{filter:'blur(0px)',opacity:0},{filter:'blur(12px)',opacity:.65}],
    {duration:240,easing:'ease-out'});
 }
 // Grow out of the "その他" button it was opened from, then go browser-fullscreen: in browser
 // fullscreen the page behind is hidden, so the button would grow over black.
 const goFullscreen=()=>{hidePageBehindFullscreen(box,true);if(practiceFullscreen===box&&!box.inert&&box.requestFullscreen)void box.requestFullscreen().then(()=>{box.dataset.native='true';}).catch(()=>{});};
 // Opened by itself with the Now Playing page: over the window, fading in (nothing was pressed to
 // grow out of, and the browser's fullscreen asks for a click).
 if(options.auto===true){if(playerFeedbackEnabled())box.animate([{opacity:0},{opacity:1}],{duration:260,easing:'ease-out'}).finished.then(()=>hidePageBehindFullscreen(box,true),()=>{});else hidePageBehindFullscreen(box,true);return;}
 const opener=document.querySelector('#ytmls-more > summary');
 const morph=opener?.getClientRects().length&&typeof glassMorph==='function'?glassMorph(box,opener):null;
 if(morph){box.openedFrom=opener;morph.finished.then(goFullscreen,()=>{});}else goFullscreen();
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
}
function practiceTick() {
 reportPracticeLoadError();applyPracticePrefs();ensurePracticeControls();if(typeof ensureEnhancementControls === "function")ensureEnhancementControls();maybeAutoImmersive();refreshPracticeFullscreen();
}
// ---------- 再生画面を開いたら全画面歌詞にする (test, off by default) ----------
// When YouTube Music's Now Playing page opens and the song has lyrics, the fullscreen lyrics open
// over the window (not the browser's fullscreen: no pop-up from the browser, the window stays a
// window). Closing them closes the Now Playing page too, back to where the person was.
const autoImmersive = {wasOpen: false, pendingSince: 0};
function playerPageIsOpen() {
 const layout = document.querySelector('ytmusic-app-layout');
 return Boolean(layout?.hasAttribute('player-page-open') && !layout.hasAttribute('player-fullscreened'));
}
function maybeAutoImmersive() {
 const open = playerPageIsOpen();
 if (open && !autoImmersive.wasOpen) autoImmersive.pendingSince = performance.now();
 if (!open) autoImmersive.pendingSince = 0;
 autoImmersive.wasOpen = open;
 if (!autoImmersive.pendingSince || STATE.autoImmersive !== true || !STATE.enabled) return;
 // The lyrics can still be coming: wait for them a few seconds, then leave the page as it is.
 if (performance.now() - autoImmersive.pendingSince > 6000) { autoImmersive.pendingSince = 0; return; }
 if (practiceFullscreen) { autoImmersive.pendingSince = 0; return; }
 const id = getAuthoritativeVideoId();
 if (!STATE.lines.length || (STATE.displayedVideoId && id && STATE.displayedVideoId !== id)) return;
 autoImmersive.pendingSince = 0;
 openPracticeFullscreen({auto: true});
}
