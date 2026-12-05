import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = name => fs.readFileSync(new URL('../src/content/' + name, import.meta.url),'utf8');
function tracking() {
  let now=100, resize; const frames=[], scrolls=[];
  const line={isConnected:true,getBoundingClientRect:()=>({top:400,height:40})};
  const list={isConnected:true,clientHeight:500,scrollHeight:2000, scrollTop:100, children:[line], style:{getPropertyValue(){return '';},setProperty(){}},
    getBoundingClientRect:()=>({top:0}),scrollTo:arg=>scrolls.push(arg),addEventListener(){}};
  const c=vm.createContext({STATE:{enabled:true,hasSync:true,trackingEnabled:true,trackingPosition:42,manualScrollReturnMs:5000,currentIndex:0},
    listEl:list,manualScrollUntil:0,pendingReturnToCurrent:false,autoScrollUntil:0,scrollInteractionBound:false,
    performance:{now:()=>now},requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},cancelAnimationFrame(){frames.length=0;},
    document:{documentElement:{classList:{contains:()=>false}}}, ResizeObserver:class {constructor(fn){resize=fn;}observe(){}}, window:{addEventListener(){}},
    canTrackCurrentPlayback:()=>true,getVideoElement:()=>({})});
  vm.runInContext(source('tracking.js'),c);
  return {c,line,list,frames,scrolls,setNow:n=>now=n,resize:()=>resize()};
}
test('tracking: configurable focus and original start position',()=>{
  const {c,line,scrolls}=tracking();
  c.scrollCurrentLineIntoView(line,'auto'); assert.equal(scrolls.at(-1).top,310);
  c.STATE.trackingPosition=50; c.scrollCurrentLineIntoView(line,'auto'); assert.equal(scrolls.at(-1).top,270);
  line.getBoundingClientRect=()=>({top:-76,height:40});
  c.scrollCurrentLineIntoView(line,'auto'); assert.equal(scrolls.at(-1).top,0);
});

test('tracking animation: the wave (list at its place at once, rows glide), short ease without motion, cancels for manual input and honors reduced motion',()=>{
  const h=tracking();
  // Motion on: the list goes to the line at once; the rows' own staggered glide (with its small
  // overshoot) is the browser's animation of each row (waveLyricsScroll), not frames here.
  h.c.scrollCurrentLineIntoView(h.line);
  assert.equal(h.scrolls.length,1);assert.equal(h.scrolls.at(-1).top,310);assert.equal(h.scrolls.at(-1).left,0);assert.equal(h.frames.length,0);
  const rows=[];
  h.c.Element=class{};h.c.Element.prototype.animate=()=>{};
  h.list.getBoundingClientRect=()=>({top:0,bottom:500});
  h.list.children=[0,1,2].map(i=>({getBoundingClientRect:()=>({top:i*100,bottom:i*100+40}),getAnimations:()=>[],animate(keys,timing){rows.push({keys,timing});return {};}}));
  const plainScrollTo=h.list.scrollTo;
  h.list.scrollTo=arg=>{h.scrolls.push(arg);h.list.scrollTop=arg.top;};h.list.scrollTop=100;
  h.c.waveLyricsScroll(h.list,310,500);
  h.list.scrollTo=plainScrollTo;h.list.scrollTop=100;
  assert.deepEqual(rows.map(r=>r.timing.delay),[0,32,64],'each row a little after the one above');
  assert.equal(rows[0].keys[0].translate,'0 210px','starting from where it was');
  h.list.children=[h.line];
  h.c.document.documentElement.classList.contains=name=>name==='ytmls-extra-motion-disabled';
  h.c.scrollCurrentLineIntoView(h.line);h.setNow(1000);h.frames.shift()(1000);assert.equal(h.scrolls.at(-1).top,310);
  h.c.document.documentElement.classList.contains=()=>false;
  h.c.scrollCurrentLineIntoView(h.line);h.c.pauseAutoScrollFromUser();assert.equal(h.frames.length,0);
  h.c.manualScrollUntil=0;h.c.matchMedia=()=>({matches:true});
  h.c.scrollCurrentLineIntoView(h.line);assert.equal(h.frames.length,0);assert.equal(h.scrolls.at(-1).top,310);
});
test('resize: events coalesce and respect manual reading and tracking disabled',()=>{
  const h=tracking();h.c.bindScrollInteraction();h.c.pauseAutoScrollFromUser();
  assert.equal(h.c.manualScrollUntil,5100);
  h.resize();h.resize();assert.equal(h.frames.length,1);h.frames.shift()();
  assert.equal(h.scrolls.length,0);assert.equal(h.c.pendingReturnToCurrent,true);
  h.setNow(5200);h.list.clientHeight=600;h.resize();h.frames.shift()();
  assert.equal(h.scrolls.at(-1).top,268);
  h.c.STATE.trackingEnabled=false;h.resize();h.frames.shift()();assert.equal(h.scrolls.length,1);
});
test('quick timing: dispatch captures track identity, rejects mismatch and reports errors',async()=>{
  const sent=[],errors=[];
  const c=vm.createContext({STATE:{enabled:true,trackTimingOffsetsLoaded:true,hasSync:true,displayedVideoId:'a'},getAuthoritativeVideoId:()=> 'a',
    sendUserDataMutation:async p=>{sent.push(p);},reportSaveError:e=>errors.push(e)});
  vm.runInContext(source('timing-offset.js'),c);
  await c.nudgeCurrentTrackTiming(100);assert.equal(sent[0].videoId,'a');assert.equal(sent[0].deltaMs,100);assert.equal(sent[0].action,'nudgeTiming');
  c.STATE.displayedVideoId='b';await c.nudgeCurrentTrackTiming(-100);assert.equal(sent.length,1);
  c.STATE.displayedVideoId='a';c.sendUserDataMutation=async()=>{throw Error('quota');};await c.nudgeCurrentTrackTiming(100);assert.equal(errors[0].message,'quota');
});
test('tracking settings: bounds and invalid backup values use defaults',()=>{
  const c=vm.createContext({});vm.runInContext(source('settings.js'),c);
  for(const invalid of [undefined,null,'42',NaN,Infinity,{}]) assert.equal(c.boundedTrackingSetting(invalid,42,25,65),42);
  assert.equal(c.boundedTrackingSetting(0,42,25,65),25);
  assert.equal(c.boundedTrackingSetting(90,42,25,65),65);
  assert.equal(c.boundedTrackingSetting(5000,3500,1000,10000),5000);
});

test('settings: saved values load and sync updates apply without local-key interference',()=>{
 let loaded,changed,aligned=0,highlighted=0;
 const c=vm.createContext({STATE:{hasSync:true,enabled:true},DEFAULT_PROVIDER_ORDER:[],normalizedProviderEnabled:()=>({}),normalizedProviderOrder:()=>[],
 chrome:{storage:{sync:{get:(defaults,cb)=>loaded=()=>cb({...defaults,uiVersion:9,trackingPosition:35,manualScrollReturnMs:5000}),remove(){}},onChanged:{addListener:cb=>changed=cb}}},
 applySettings(){},tick(){},scheduleTrackingRealignment(){aligned++;},isManualScrollPaused:()=>false,
 TRACK_TIMING_OFFSETS_STORAGE_KEY:'timing',LYRICS_EDITS_STORAGE_KEY:'edits',MANUAL_SEARCH_STORAGE_KEY:'manual',PINNED_LYRICS_STORAGE_KEY:'pinned',LOCAL_LYRICS_STORAGE_KEY:'local',
 updateTrackTimingControl(){},getVideoElement:()=>({}),canTrackCurrentPlayback:()=>true,getAuthoritativePlaybackTime:()=>20,updateHighlight:()=>highlighted++});
 vm.runInContext(source('settings.js'),c);c.loadSettings();loaded();
 assert.equal(c.STATE.trackingPosition,35);assert.equal(c.STATE.manualScrollReturnMs,5000);
 changed({trackingPosition:{newValue:60}},'sync');assert.equal(c.STATE.trackingPosition,60);assert.equal(aligned,1);
 changed({trackingPosition:{newValue:25}},'local');assert.equal(c.STATE.trackingPosition,60);
 changed({manualScrollReturnMs:{}},'sync');assert.equal(c.STATE.manualScrollReturnMs,3500);
 changed({timing:{newValue:{song:{offsetMs:100}}}},'local');assert.equal(c.STATE.trackTimingOffsets.song.offsetMs,100);assert.equal(highlighted,1);
});

test('quick timing UI: only the direction at its limit is disabled and explained',()=>{
 const attrs=()=>({setAttribute(k,v){this['@'+k]=v;},getAttribute(k){return this['@'+k]??null;}});
 const buttons=[{dataset:{nudge:'100'}, ...attrs()},{dataset:{nudge:'-100'}, ...attrs()}];
 const c=vm.createContext({STATE:{enabled:true,hasSync:true,trackTimingOffsetsLoaded:true,displayedVideoId:'a'},
 trackTimingButtonEl:{setAttribute(){}},trackTimingPopoverEl:{hidden:true,querySelectorAll:()=>buttons},trackTimingButtonLabelEl:null,trackTimingTitleEl:null,trackTimingAddPointEl:null,trackTimingTotalEl:null,
 lyricsHealthState:()=>({label:'ok'}),
 setTextIfChanged:(el,v)=>{if(el&&el.textContent!==v)el.textContent=v;},setAttrIfChanged:(el,k,v)=>{if(el)el.setAttribute(k,v);},setPropIfChanged:(el,k,v)=>{if(el&&el[k]!==v)el[k]=v;}});
 vm.runInContext(source('timing-offset.js'),c);
 c.updateOffsetPreview=()=>{};c.getTrackOffsetVideoId=()=> 'a';c.effectiveTimingOffsetMs=()=>0;
 c.getTrackTimingPoints=()=>[{position:0,offsetMs:20000}];c.updateTrackTimingControl(false);
 assert.equal(buttons[0].disabled,true);assert.match(buttons[0].textContent,/上限/);assert.equal(buttons[1].disabled,false);
 c.getTrackTimingPoints=()=>[{position:0,offsetMs:-20000}];c.updateTrackTimingControl(false);
 assert.equal(buttons[0].disabled,false);assert.equal(buttons[1].disabled,true);
});

test('initial layout: hidden lyrics defer positioning and become aligned immediately on visibility',()=>{
 const h=tracking();h.list.clientHeight=0;
 assert.equal(h.c.scrollCurrentLineIntoView(h.line,'auto'),false);
 assert.equal(h.c.pendingReturnToCurrent,true);assert.equal(h.scrolls.length,0);
 h.list.clientHeight=500;h.c.scheduleTrackingRealignment();h.frames.shift()();
 assert.equal(h.scrolls.at(-1).behavior,'instant');assert.equal(h.c.pendingReturnToCurrent,false);
});

test('lyrics seek resumes immediately instead of retaining manual pause or startup guard',()=>{
 const h=tracking();let cleared=0;h.c.clearTrackStartGuard=()=>cleared++;
 h.c.manualScrollUntil=9999;h.c.STATE.currentWordIndex=3;
 h.c.resumeTrackingAfterLyricsSeek();
 assert.equal(cleared,1);assert.equal(h.c.manualScrollUntil,0);
 assert.equal(h.c.pendingReturnToCurrent,true);assert.equal(h.c.STATE.currentIndex,-1);
 assert.equal(h.c.STATE.currentWordIndex,-1);assert.equal(h.frames.length,1);
});


test('user data save failures from runtime messaging are shown in Japanese', async () => {
  const c = vm.createContext({STATE: {contextInvalidated: false}, setStatus() {}, document: {}, setTimeout, clearTimeout, chrome: {runtime: {id: 'ext', sendMessage: async () => { throw new Error('Could not establish connection. Receiving end does not exist.'); }}}});
  vm.runInContext(fs.readFileSync(new URL('../src/content/remote-fetch.js', import.meta.url), 'utf8'), c);
  await assert.rejects(c.sendUserDataMutation({action: 'entry'}), {message: '保存できませんでした。もう一度お試しください。'});
  c.chrome.runtime.sendMessage = async () => ({ok: false, error: 'ほかの画面で読み仮名が更新されました。'});
  await assert.rejects(c.sendUserDataMutation({action: 'entry'}), {message: 'ほかの画面で読み仮名が更新されました。'});
});

test('a candidate chosen during the search is not reported as missing when the search ends', async () => {
  let statuses = [];
  const STATE = {manualSearchOverridesLoaded:true, pinnedLyricsLoaded:true, localLyricsLoaded:true, trackCandidateKey:'', trackCandidateSince:0,
    lastTrackKey:null, searchGeneration:0, lyricCandidates:[], providerEnabled:{youtubeMusic:true, betterLyrics:false, lrclib:false, unison:false, binilyrics:false, karalyr:false},
    lyricsCache:new Map(), videoIdChangedAt:0, observedVideoId:'', manualSelectedCandidateId:'', hasLyricsResult:false};
  let now = 0;
  const c = vm.createContext({STATE, performance:{now:()=>now}, setTimeout, clearTimeout, SEARCH_DEADLINE_MS:20000, SEARCH_DEADLINE_SHOWN_MS:30000, cancelUnwantedRemoteFetches(){},
    getVideoElement:()=>null, getFreshPlayerSnapshot:()=>({videoId:'song', playerState:1}), getVideoId:()=> 'song', getPlayerVideoIdFromDom:()=> 'song',
    getTrackInfo:()=>({videoId:'song', title:'曲', artist:'歌手'}), effectiveSearchInfo:i=>i, titlesLikelySame:()=>false,
    openLyricsTabForTrack(){}, getAuthoritativeVideoId:()=> 'song', updateLyricsToolsUi(){}, localLyricsResult:()=>null, getLocalLyricsEntry:()=>null, getPinnedLyricsEntry:()=>null,
    lyricsCacheKey:()=> '', clearLyricsForNewTrack(){ STATE.isSearching = true; }, getTrackDuration:async()=>200, inferTrackLanguage:()=> 'ja',
    waitForNativeLyrics:async()=>null, detectLyricsLanguageFromText:()=> 'unknown', sanitizeCandidateForTrackLanguage:()=>null, lyricsLanguageFit:()=>-1,
    candidateRecommendationScore:()=>0, resultQuality:()=>1, lyricCandidateIdentity:r=>r.id, upsertLyricsCandidate(){},
    applyLyricsResult(){ STATE.hasLyricsResult = true; return true; }, rememberLyricsInCache(){}, applySettings(){}, ensureLyricsMount(){}, renderLines(){},
    setStatus:text=>statuses.push(text),
    fetchFromYouTubeMusic:async()=>{ STATE.manualSelectedCandidateId = 'picked'; STATE.hasLyricsResult = true; return null; }});
  vm.runInContext(source('track-search.js'), c);
  await c.checkTrackChange(); now = 1000; await c.checkTrackChange();
  assert.equal(STATE.hasLyricsResult, true);
  assert.ok(!statuses.some(text => /見つかりませんでした/.test(text)), statuses.join(' / '));
});

test('opening the candidate list collects other providers without switching the shown lyrics', async () => {
  const lines = text => [{time: 1, text}];
  const STATE = {lastTrackKey: 'v::t::a', searchGeneration: 3, isSearching: false, candidateSearchKey: '', candidateCollectToken: 0, lastTrackInfo: {videoId: 'v', title: 't', artist: 'a'},
    providerEnabled: {youtubeMusic: false, betterLyrics: false, lrclib: true, unison: true, binilyrics: false, karalyr: false},
    lyricCandidates: [{id: 'cached', result: {_providerKey: 'lrclib', lines: lines('A'), syncLevel: 'line'}}]};
  let applied = 0, calls = 0, refreshes = 0;
  const c = vm.createContext({STATE, setTimeout, clearTimeout,
    getTrackDuration: async () => 200, inferTrackLanguage: () => 'ja', sanitizeCandidateForTrackLanguage: r => r,
    candidateRecommendationScore: () => 50, lyricsTextForLanguage: r => r.lines.map(l => l.text).join('\n'),
    lyricCandidateIdentity: r => r._providerKey + ':' + r.lines[0].text,
    upsertLyricsCandidate: r => STATE.lyricCandidates.push({id: r._candidateId, result: r}),
    refreshCandidatePane: () => { refreshes++; }, applyLyricsResult: () => { applied++; },
    fetchFromLrclib: async () => { calls++; return {lines: lines('A'), syncLevel: 'line'}; },
    fetchFromLrclibQuick: async () => { calls++; return {lines: lines('A'), syncLevel: 'line'}; },
    fetchFromUnison: async () => { calls++; return {lines: lines('B'), syncLevel: 'word'}; }});
  vm.runInContext(source('track-search.js'), c);
  await c.collectMoreCandidates();
  assert.deepEqual(STATE.lyricCandidates.map(x => x.id), ['cached', 'unison:B']);
  assert.equal(applied, 0); assert.equal(STATE.isCollectingCandidates, false); assert.ok(refreshes >= 2);
  await c.collectMoreCandidates(); assert.equal(calls, 3, 'searches once per song');
});

function collector(overrides = {}) {
  const STATE = {lastTrackKey: 'v::t::a', searchGeneration: 3, isSearching: false, candidateSearchKey: '', candidateCollectToken: 0,
    lastTrackInfo: {videoId: 'v', title: 't', artist: 'a'}, activeSearchInfo: {videoId: 'v2', title: 'next', artist: 'b'},
    providerEnabled: {youtubeMusic: false, betterLyrics: false, lrclib: false, unison: true, binilyrics: false, karalyr: false},
    lyricCandidates: [], ...overrides};
  const queried = []; let release;
  const gate = new Promise(resolve => { release = resolve; });
  const c = vm.createContext({STATE, setTimeout, clearTimeout,
    getTrackDuration: async () => 200, inferTrackLanguage: () => 'ja', sanitizeCandidateForTrackLanguage: r => r,
    candidateRecommendationScore: () => 50, lyricsTextForLanguage: r => r.lines.map(l => l.text).join('\n'),
    lyricCandidateIdentity: r => r._providerKey + ':' + r.lines[0].text,
    upsertLyricsCandidate: r => STATE.lyricCandidates.push({id: r._candidateId, result: r}),
    refreshCandidatePane() {}, applyLyricsResult() {},
    fetchFromUnison: async info => { queried.push(info.title); await gate; return {lines: [{time: 1, text: 'B'}], syncLevel: 'line'}; }});
  vm.runInContext(source('track-search.js'), c);
  return {c, STATE, queried, release};
}

test('candidate collection searches the song the list belongs to, not the next one still settling', async () => {
  const h = collector();
  const run = h.c.collectMoreCandidates(); h.release(); await run;
  assert.deepEqual(h.queried, ['t']);
  const mismatch = collector({lastTrackInfo: {videoId: 'v2', title: 'next', artist: 'b'}});
  await mismatch.c.collectMoreCandidates();
  assert.deepEqual(mismatch.queried, [], 'info that does not match the key is not searched');
  assert.equal(mismatch.STATE.isCollectingCandidates, undefined);
});

test('an abandoned candidate collection clears its note and lets the list retry', async () => {
  const h = collector();
  const run = h.c.collectMoreCandidates();
  assert.equal(h.STATE.isCollectingCandidates, true);
  h.STATE.searchGeneration++; // e.g. local lyrics were saved while providers were running
  h.release(); await run;
  assert.equal(h.STATE.isCollectingCandidates, false);
  assert.equal(h.STATE.candidateSearchKey, '');
  assert.deepEqual(h.STATE.lyricCandidates, [], 'results from the abandoned run are dropped');
});

test('a new search for a song resets its candidate collection so returning to it fills the list again', () => {
  const text = source('track-search.js'); const storage = source('lyrics-storage.js');
  const start = text.slice(text.indexOf('STATE.lastTrackKey = key;'), text.indexOf('const oldNativeSignature'));
  assert.match(start, /STATE\.lastTrackInfo = info;/);
  assert.match(start, /STATE\.candidateSearchKey = "";/);
  const clear = storage.slice(storage.indexOf('function clearLyricsForNewTrack'), storage.indexOf('STATE.isSearching = true;', storage.indexOf('function clearLyricsForNewTrack')));
  assert.match(clear, /STATE\.candidateSearchKey = "";/);
});

test('seeked: right after a click on a line, the place asked for counts, not a media clock that counts earlier songs too',()=>{
  const rows=[0,1,2,3].map(()=>({classList:{toggle(){},contains(){return false;}},getBoundingClientRect:()=>({top:0,height:40}),querySelectorAll:()=>[]}));
  let now=1000;
  const media={currentTime:400,seeking:false};
  const c=vm.createContext({STATE:{enabled:true,hasSync:true,trackingEnabled:true,trackingPosition:42,lines:[{time:0},{time:10},{time:20},{time:200}],currentIndex:-1,currentWordIndex:-1,syncLevel:'line',
      lastRequestedSeek:{videoId:'v',time:10.5,at:900},playerSnapshot:{timeSource:'player-api'}},
    listEl:{children:rows,clientHeight:0,style:{getPropertyValue(){return '';},setProperty(){}}},manualScrollUntil:0,pendingReturnToCurrent:false,autoScrollUntil:0,
    performance:{now:()=>now},requestAnimationFrame:()=>1,cancelAnimationFrame(){},document:{documentElement:{classList:{contains:()=>false}}},window:{addEventListener(){}},
    getVideoElement:()=>media,canTrackCurrentPlayback:()=>true,getGuardedPlaybackTime:()=>5,getAuthoritativeVideoId:()=>'v',getAuthoritativeDuration:()=>220,timingOffsetSeconds:()=>0});
  vm.runInContext(source('tracking.js'),c);
  c.updateHighlight(0,true,media);
  assert.equal(c.STATE.currentIndex,1,'the line clicked (10.5s), not 400s');
  // Long after, with the player's time not from the media element: that clock is not used.
  now=10000;c.STATE.currentIndex=-1;
  c.updateHighlight(0,true,media);
  assert.equal(c.STATE.currentIndex,0,'the guarded player time (5s)');
});
