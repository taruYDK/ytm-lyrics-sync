// Convenience controls reuse the existing playback and settings paths.
function ensureEnhancementControls(){
 const menu=lyricsToolsEl?.querySelector('.ytmls-more-menu');if(!menu||!panelEl)return;
 const display = menu.querySelector('#ytmls-practice-controls');
 const playback = menu.querySelector('#ytmls-playback-menu');
 if (!display || !playback) return;
 if (!display.querySelector('.ytmls-size-presets')) {
  const sizes=document.createElement('div');sizes.className='ytmls-size-presets';sizes.setAttribute('aria-label','歌詞の文字サイズ');
  for(const [name,size] of [['小',26],['中',32],['大',40]]){const button=practiceButton(sizes,name,()=>{
   const id=practiceVideoId();if(!practiceCurrent(id)||!practiceLocalReady||!practiceSyncReady)return;
   // Shown at once (the lyrics and the chosen button); the save follows in order. The button
   // stays usable while saving, so a quick change of mind is never ignored.
   practicePendingSettings[id]={...(practicePendingSettings[id]||{}),fontSize:size};
   applyPracticePrefs();
   for(const other of sizes.querySelectorAll(':scope > button'))other.setAttribute('aria-pressed',String(other===button));
   button.dataset.saving='true';
   void queuePracticeSettingsSave(()=>savePracticeEntry(id,{...practiceEntry(id),settings:{...(practiceEntry(id).settings||{}),fontSize:size}}))
    .then(()=>{
     button.removeAttribute('aria-description');
     // The last choice wins: drop the pending value once its own save is done.
     if(practicePendingSettings[id]?.fontSize===size){delete practicePendingSettings[id];applyPracticePrefs();}
    })
    .catch(e=>{
     // Keep the chosen size on screen for now (it stays pending) and say why it was not kept.
     button.setAttribute('aria-description', '保存できませんでした：'+e.message);
     if(typeof reportSaveError==='function')reportSaveError(e);
    })
    .finally(()=>{delete button.dataset.saving;});
  });button.setAttribute('aria-label','文字サイズ '+name);button.dataset.size=String(size);}
  const sizeLabel=display.querySelector('.ytmls-menu-label');if(sizeLabel)sizeLabel.after(sizes);else display.prepend(sizes);
  if(typeof attachGlassSegment==='function')attachGlassSegment(sizes);
  const mode=practiceButton(playback,'読むモード',()=>{chrome.storage.sync.set({trackingEnabled:!STATE.trackingEnabled},()=>{if(chrome.runtime.lastError)mode.setAttribute('aria-description', '設定を保存できませんでした');});});mode.id='ytmls-reading-mode';mode.dataset.icon='book';
  // Timing is adjusted from the player bar's 歌詞 0.0秒 button (inside this menu on narrow windows), so no second entry here.
 }
 // The menu may have been partly drawn again: the button is made again on its own if missing.
 let mode=playback.querySelector('#ytmls-reading-mode');
 if(!mode&&typeof practiceButton==='function'){mode=practiceButton(playback,'読むモード',()=>{chrome.storage.sync.set({trackingEnabled:!STATE.trackingEnabled},()=>{if(chrome.runtime.lastError)mode.setAttribute('aria-description', '設定を保存できませんでした');});});mode.id='ytmls-reading-mode';mode.dataset.icon='book';}
 const modeLabel=STATE.trackingEnabled?'読むモードに切り替え':'追跡モードに切り替え';if(mode){if(mode.textContent!==modeLabel)mode.textContent=modeLabel;mode.removeAttribute('aria-pressed');}
 const available=practiceCurrent(STATE.displayedVideoId)&&STATE.lines.length>0;
 display.querySelectorAll('.ytmls-size-presets button').forEach(b=>{if(!b.dataset.saving)b.disabled=!available||!practiceLocalReady||!practiceSyncReady;const current=String(Number(b.dataset.size)===Number(STATE.fontSize));if(b.getAttribute('aria-pressed')!==current)b.setAttribute('aria-pressed',current);});
 const empty = panelEl.querySelector('#ytmls-empty');
 if (!empty) return;
 let emptyActions=empty.querySelector('#ytmls-empty-actions');
 if(!emptyActions){emptyActions=document.createElement('div');emptyActions.id='ytmls-empty-actions';
  practiceButton(emptyActions,'歌詞を追加',()=>renderLocalLyricsPane());practiceButton(emptyActions,'別の条件で探す',()=>renderManualSearchPane());empty.append(emptyActions);}
 emptyActions.hidden=Boolean(STATE.lines.length||STATE.isSearching||!STATE.enabled||!STATE.lastTrackKey);
 emptyActions.children[0].disabled = Boolean(localLyricsButtonEl?.disabled);
 emptyActions.children[1].disabled = Boolean(manualSearchButtonEl?.disabled);
}
