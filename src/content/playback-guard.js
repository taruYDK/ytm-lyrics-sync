  // ---------- 曲の変わり目の見張り ----------
  // YouTube Music changes the address, the title, the media element and its time one after another
  // when the song changes; the lyrics must not follow the song before in between.
  function beginEndedPlaybackTransition() {
    const now = performance.now();
    const media = getVideoElement();
    clearTrackStartGuard();
    // ended 発火時は YouTube Music 側が「次曲のURL/タイトルリンク」だけを
    // 先に更新していることがある。player/URLを先に採用すると、次曲IDを
    // 「終了した曲」と誤記録して永久待機になるため、実際に表示していた
    // 歌詞のvideoIdを最優先する。
    const endingVideoId =
      STATE.displayedVideoId ||
      STATE.stableTrackVideoId ||
      STATE.lastDisplayedVideoId ||
      STATE.observedVideoId ||
      getVideoId() ||
      getPlayerVideoIdFromDom() ||
      "";

    STATE.endedTransitionPending = true;
    STATE.endedVideoId = String(endingVideoId || "");
    STATE.endedTitle = String(STATE.stableTrackTitle || STATE.lastDisplayedTitle || "");
    STATE.endedNextVideoId = "";
    STATE.endedNextReadySince = 0;
    STATE.endedTimeResetSeen = false;
    STATE.endedTimeResetSeenAt = 0;
    STATE.endedAt = now;

    // 通常の遷移ガードも同時に立てるが、targetには「次曲」をまだ入れない。
    // ended直後はURLが終了曲のままなので、ここで旧videoIdを次曲扱いしないことが重要。
    STATE.playbackTransitionPending = true;
    STATE.transitionStartedAt = now;
    STATE.transitionTargetVideoId = "";
    STATE.transitionOldTime = getAuthoritativePlaybackTime(media) ?? 0;
    STATE.transitionOldDuration = getAuthoritativeDuration(media) ?? 0;
    STATE.transitionOldSrc = String(media?.currentSrc || "");
    STATE.currentIndex = -1;
    STATE.currentWordIndex = -1;
    resetLyricsScrollPosition();
  }

  function clearEndedTransitionGuard() {
    STATE.endedTransitionPending = false;
    STATE.endedVideoId = "";
    STATE.endedTitle = "";
    STATE.endedNextVideoId = "";
    STATE.endedNextReadySince = 0;
    STATE.endedTimeResetSeen = false;
    STATE.endedTimeResetSeenAt = 0;
    STATE.endedAt = 0;
  }

  function markPlaybackTransition(targetVideoId = "") {
    const now = performance.now();
    const target = String(targetVideoId || getVideoId() || "");

    // 同じ遷移に対する ended / URL変化の重複通知では基準値を上書きしない。
    // ただし高速でさらに次曲へ送られ、targetVideoId 自体が変わった場合は
    // 新しい遷移として基準値を取り直す。これで A→B→C の連打にも追従する。
    if (
      STATE.playbackTransitionPending &&
      now - STATE.transitionStartedAt < 8000 &&
      (!target || !STATE.transitionTargetVideoId || target === STATE.transitionTargetVideoId)
    ) {
      return;
    }

    const media = getVideoElement();
    STATE.playbackTransitionPending = true;
    STATE.transitionStartedAt = now;
    STATE.transitionTargetVideoId = target;
    STATE.transitionOldTime = getAuthoritativePlaybackTime(media) ?? 0;
    STATE.transitionOldDuration = getAuthoritativeDuration(media) ?? 0;
    STATE.transitionOldSrc = String(media?.currentSrc || "");
    resetLyricsScrollPosition();
  }

  function armTrackStartGuard(videoId = "", mediaTime = 0) {
    const now = performance.now();
    const t = Number(mediaTime);
    const safeStart = Number.isFinite(t) ? Math.max(0, Math.min(t, 6)) : 0;
    STATE.trackStartGuardActive = true;
    STATE.trackStartGuardVideoId = String(videoId || getPlayerVideoIdFromDom() || getVideoId() || "");
    STATE.trackStartGuardWallAt = now;
    STATE.trackStartGuardMediaAt = safeStart;
    STATE.trackStartGuardLastSafeTime = safeStart;
    STATE.trackStartGuardLastSafeAt = now;
  }

  function clearTrackStartGuard() {
    STATE.trackStartGuardActive = false;
    STATE.trackStartGuardVideoId = "";
    STATE.trackStartGuardWallAt = 0;
    STATE.trackStartGuardMediaAt = 0;
    STATE.trackStartGuardLastSafeTime = 0;
    STATE.trackStartGuardLastSafeAt = 0;
  }

  function getGuardedPlaybackTime(media = getVideoElement()) {
    const authoritative = getAuthoritativePlaybackTime(media);
    const raw = Number(authoritative);
    if (!Number.isFinite(raw) || raw < 0) return null;
    if (!STATE.trackStartGuardActive) return raw;

    const now = performance.now();
    const guardAgeMs = Math.max(0, now - STATE.trackStartGuardWallAt);

    // YouTube Music の #movie_player 内タイトルリンクは次曲開始後もしばらく前曲IDを
    // 返すことがある。ここでID不一致を即returnすると、ガード解除処理まで到達できず
    // 正常な timeupdate まで永久に捨て続けてしまう。
    // 開始ガードは「時刻の異常値を短時間だけ落とす」役目に限定し、ID不一致では止めない。
    // さらに必ずタイムアウトさせ、何があっても追跡が永久停止しないようにする。
    if (guardAgeMs >= 2800) {
      clearTrackStartGuard();
      return raw;
    }

    const elapsed = guardAgeMs / 1000;
    const lastSafe = Number(STATE.trackStartGuardLastSafeTime) || 0;
    const sinceLastSafe = Math.max(0, (now - STATE.trackStartGuardLastSafeAt) / 1000);

    // 曲開始からの実時間より大幅に先へ飛んだ値だけを、前曲の残留 currentTime とみなす。
    // 0〜10秒台の正常な開始追跡は優先して通し、旧曲の数十秒〜終端への瞬間移動を落とす。
    const maxFromStart = STATE.trackStartGuardMediaAt + elapsed * 3.0 + 4.5;
    const maxFromLast = lastSafe + sinceLastSafe * 3.0 + 4.5;
    const implausibleForwardJump = raw > 12 && raw > maxFromStart && raw > maxFromLast;
    if (implausibleForwardJump) return null;

    // 自然に進んだ値を安全値として採用。小さな巻き戻りはイベントの揺れとして許容する。
    if (raw >= lastSafe - 1.25 || raw <= 4.0) {
      STATE.trackStartGuardLastSafeTime = raw;
      STATE.trackStartGuardLastSafeAt = now;
    }

    // 1秒強、自然な時刻だけで進めたら早めに通常追跡へ戻す。
    if (guardAgeMs >= 1200 && raw <= maxFromStart + 2.0) {
      clearTrackStartGuard();
    }
    return raw;
  }

  // The change of songs is over: the lyrics follow the new song from its start.
  function finishPlaybackTransition() {
    STATE.playbackTransitionPending = false;
    STATE.transitionTargetVideoId = "";
    STATE.currentIndex = -1;
    STATE.currentWordIndex = -1;
    resetLyricsScrollPosition();
  }

  // 歌詞を今の再生位置に合わせてよいか。曲が変わる間は、前の曲の時刻が残っていることがあるので待つ。
  // Asked on every frame; while a change of songs is under way each call also moves it along.
  function canTrackCurrentPlayback(media = getVideoElement()) {
    const playerSnap = getFreshPlayerSnapshot();
    const playerHasPlayback = Boolean(
      playerSnap && playerSnap.videoId && Number.isFinite(playerSnap.currentTime) && playerSnap.playerState !== 0
    );
    // 古いvideo要素が ended=true のまま残っていても、Player API が次曲を示していれば追跡する。
    if ((!media || media.ended) && !playerHasPlayback) return false;
    // Player API の videoId と表示中歌詞が一致しているなら、これを最優先する。
    // 自動次曲時に古い <video> や title-link がDOMへ残っていても、その時刻を追跡へ使わない。
    if (playerSnap && playerSnap.videoId && STATE.displayedVideoId) return trackByPlayer(playerSnap.videoId);
    if (STATE.endedTransitionPending) return trackAfterEnded(media);
    return trackByPageIds(media);
  }

  function trackByPlayer(playerVideoId) {
    if (playerVideoId !== STATE.displayedVideoId) return false;
    // ended遷移中でも、プレイヤー本体が「表示中歌詞の次曲」を示していれば遷移完了。
    const nextSongShown = STATE.endedTransitionPending && playerVideoId !== STATE.endedVideoId;
    if (nextSongShown) clearEndedTransitionGuard();
    if (nextSongShown || STATE.playbackTransitionPending) {
      clearTrackStartGuard();
      finishPlaybackTransition();
    }
    return true;
  }

  // What the page shows of the playback, against what it was when the change of songs began.
  function playbackAgainstOld(media) {
    const time = Number(getAuthoritativePlaybackTime(media));
    const duration = Number(getAuthoritativeDuration(media));
    const src = String(media?.currentSrc || "");
    const oldTime = Number(STATE.transitionOldTime);
    const oldDuration = Number(STATE.transitionOldDuration);
    return {
      time, duration, oldTime, oldDuration,
      srcChanged: Boolean(src && STATE.transitionOldSrc && src !== STATE.transitionOldSrc),
      durationChanged: Boolean(Number.isFinite(duration) && duration > 0 && oldDuration > 0 && Math.abs(duration - oldDuration) > 0.75),
    };
  }

  // 曲が最後まで流れて自動で次の曲へ進んだとき（または再生バーを末尾へ動かしたとき）。
  // 旧曲の終端時刻が同じvideo要素に一瞬残ることがある。「IDが変わったこと」だけには頼らない。
  // YouTube Musicは ended発火より先に次曲IDだけ更新する場合があるため、IDを取り違えても
  // currentTimeの先頭復帰・タイトル・src/durationの変化から自己復旧する。
  // Two steps, each held for a moment: the time is back at the start, then this is another song.
  function trackAfterEnded(media) {
    const now = performance.now();
    const urlVideoId = getVideoId();
    const playerVideoId = getPlayerVideoIdFromDom();
    const playback = playbackAgainstOld(media);
    const wait = () => { STATE.endedNextReadySince = 0; return false; };
    if (!Number.isFinite(playback.time)) return wait();
    // URLとプレイヤー内リンクが食い違う瞬間は、まだ混在状態なので待つ。
    if (urlVideoId && playerVideoId && urlVideoId !== playerVideoId) return wait();
    if (!endedTimeIsBackAtStart(playback, now)) return wait();

    const next = nextSongAfterEnded(String(playerVideoId || urlVideoId || ""), playback, now);
    if (!next) return wait();
    if (STATE.endedNextVideoId !== next.key || !STATE.endedNextReadySince) {
      STATE.endedNextVideoId = next.key;
      STATE.endedNextReadySince = now;
      return false;
    }
    // 1フレームだけ0秒へ戻る揺れを拾わない。tickから歌詞未取得時にも
    // この判定を進めるため、ここで解除されないまま永久停止することはない。
    if (now - STATE.endedNextReadySince < 260) return false;
    if (STATE.endedTimeResetSeenAt && now - STATE.endedTimeResetSeenAt < 260) return false;

    // 0秒復帰を確認しても、解除直後に旧曲の終端currentTimeが
    // 1サンプルだけ戻ることがあるため、次曲開始ガードを引き継ぐ。
    armTrackStartGuard(next.videoId, playback.time);
    clearEndedTransitionGuard();
    finishPlaybackTransition();
    return true;
  }

  // YouTube Music の自動次曲では「次曲のID/src/duration」が先に更新され、
  // currentTimeだけ前曲の終端値を数百ms保持することがある。それだけで追跡を許すと、新曲歌詞に
  // 前曲の終端時刻を適用して最終行へ飛ぶ。したがって ended 後は、まず currentTime が
  // 実際に先頭へ戻った事実を必須条件にする。
  function endedTimeIsBackAtStart({ time, oldTime, oldDuration }, now) {
    const stillOldTime = (Number.isFinite(oldTime) && oldTime > 2 && Math.abs(time - oldTime) <= 2.5) ||
      (Number.isFinite(oldDuration) && oldDuration > 4 && time >= oldDuration - 2.5);
    if (STATE.endedTimeResetSeen) {
      if (!stillOldTime) return true;
      // 一度0秒付近を確認した後でも、古い終端値へ戻る揺れが見えたら再度待機する。
      STATE.endedTimeResetSeen = false;
      STATE.endedTimeResetSeenAt = 0;
    } else if (time <= 6 && !stillOldTime) {
      // 0秒へ戻った1サンプルだけではまだ追跡を再開しない。
      STATE.endedTimeResetSeen = true;
      STATE.endedTimeResetSeenAt = now;
    }
    return false;
  }

  // The song playing after one ended, or null while nothing says it is another one.
  function nextSongAfterEnded(videoId, { duration, srcChanged, durationChanged }, now) {
    const age = now - STATE.endedAt;
    const titleEl = document.querySelector("ytmusic-player-bar .title") || document.querySelector(".title.ytmusic-player-bar");
    const title = titleEl ? String(titleEl.textContent || "").trim() : "";
    const titleChanged = Boolean(STATE.endedTitle && title && !titlesLikelySame(title, STATE.endedTitle));
    const idChanged = Boolean(videoId && (!STATE.endedVideoId || videoId !== STATE.endedVideoId));
    // IDを正常に取得できたケースを優先。IDを取り違えた/同一IDリピートでも、
    // 0秒付近への復帰を確認済みなら、一定時間後に自己復旧できる。
    if (!(idChanged || srcChanged || durationChanged || (titleChanged && age >= 350) || age >= 650)) return null;
    // 次曲の同期歌詞が既に表示済みなら、取得できたIDとも整合することを確認。
    // ただしID取り違え自己復旧中は time/title/src の証拠を優先する。
    const lyricsOfAnother = STATE.hasSync && STATE.displayedVideoId && videoId && STATE.displayedVideoId !== videoId;
    if (lyricsOfAnother && !titleChanged && !srcChanged && !durationChanged) return null;
    return { videoId, key: videoId || `${title}::${Math.floor(duration || 0)}` };
  }

  // Without the player's own answer: the ids in the address and in the player's title link.
  function trackByPageIds(media) {
    const shown = STATE.displayedVideoId;
    const urlVideoId = getVideoId();
    const playerVideoId = getPlayerVideoIdFromDom();
    const lyricsMatchUrl = Boolean(shown && urlVideoId && shown === urlVideoId);
    // player 内タイトルリンクのIDは、しばらく前曲のまま残ることがある（正しいものとして扱うと追跡が止まる）。
    // URL + 表示中歌詞が一致している場合は playerVideoId を「遅れている補助情報」として無視する。
    if (playerVideoId && !lyricsMatchUrl) {
      // 表示歌詞がまだ前曲(player側)なら、本当にURLだけ先行した遷移なので待つ。
      const urlAhead = urlVideoId && playerVideoId !== urlVideoId && (!shown || shown === playerVideoId);
      if (urlAhead || (shown && shown !== playerVideoId)) {
        markPlaybackTransition(urlVideoId || shown);
        return false;
      }
    }
    // 表示中の歌詞のvideoIdと実際の再生videoIdが食い違っているのに、
    // 遷移中フラグが立っていないケースは遷移処理へ合流させる。
    const idMismatch = Boolean(shown && urlVideoId && shown !== urlVideoId);
    if (idMismatch && !STATE.playbackTransitionPending) markPlaybackTransition(urlVideoId);
    if (!STATE.playbackTransitionPending) return !idMismatch;
    return trackOnceSongChanged(media, playerVideoId || urlVideoId);
  }

  // 次の曲へ進めた（スキップ・曲を選んだ）とき：時刻が戻った・音源や長さが変わったら切り替わったとみなす。
  function trackOnceSongChanged(media, videoId) {
    const { time, oldTime, srcChanged, durationChanged } = playbackAgainstOld(media);
    const age = performance.now() - STATE.transitionStartedAt;
    const timeReset = Number.isFinite(time) && ((age >= 650 && time <= 5) || (oldTime > 7 && time <= oldTime - 4));
    if (timeReset || srcChanged || durationChanged) {
      if (Number.isFinite(time) && time <= 6) armTrackStartGuard(videoId, time);
    } else if (!(age > 6000 && Number.isFinite(time) && time < oldTime) && !(age > 10000)) {
      return false; // それでも変わらなければ 10 秒で待つのをやめる
    }
    finishPlaybackTransition();
    return true;
  }

  function detectImmediateTrackTransition() {
    const activeVideoId = getAuthoritativeVideoId();
    const urlVideoId = getVideoId();
    if (!activeVideoId) return;

    // observedPlaybackVideoId は bridge側で安定確認済み。ここでは生の1フレーム値を
    // 直接採用しないため、歌詞タブ開閉時の一瞬の前曲IDで巻き戻らない。
    const observed = String(STATE.lastKnownVideoId || STATE.observedVideoId || "");
    if (!observed) {
      STATE.lastKnownVideoId = activeVideoId;
      if (urlVideoId) STATE.observedVideoId = urlVideoId;
      return;
    }

    if (activeVideoId === observed) {
      if (urlVideoId) STATE.observedVideoId = urlVideoId;

      // 表示中歌詞だけが前曲なら即破棄。
      if (STATE.displayedVideoId && STATE.displayedVideoId !== activeVideoId) {
        STATE.searchGeneration += 1;
        STATE.lastTrackKey = null;
        STATE.trackCandidateKey = "";
        STATE.trackCandidateSince = 0;
        clearLyricsForNewTrack("次の曲の歌詞を読み込み中…");
        openLyricsTabForTrack(activeVideoId);
      }
      return;
    }

    // 安定済み実再生IDが変わった時だけ本当の曲変更として確定する。
    const oldNative = extractNativeLyrics();
    STATE.previousNativeSignature = oldNative && oldNative.length ? oldNative.join("\n").trim() : "";

    markPlaybackTransition(activeVideoId);
    STATE.lastKnownVideoId = activeVideoId;
    if (urlVideoId) STATE.observedVideoId = urlVideoId;
    updateTrackTimingControl();
    STATE.videoIdChangedAt = performance.now();
    STATE.searchGeneration += 1;
    STATE.lastTrackKey = null;
    STATE.trackCandidateKey = "";
    STATE.trackCandidateSince = 0;
    clearLyricsForNewTrack("歌詞を探し中…");
    openLyricsTabForTrack(activeVideoId);
  }
