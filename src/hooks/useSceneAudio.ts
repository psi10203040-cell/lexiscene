import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const AMBIENT_IDLE_VOLUME = 0.28;
const AMBIENT_DUCKED_VOLUME = 0.12;

// Expo Audio exposes mutable native player properties for these controls.
function configurePlayers(
  ambient: ReturnType<typeof useAudioPlayer>,
  narration: ReturnType<typeof useAudioPlayer>,
  muted: boolean,
  speaking: boolean,
) {
  ambient.loop = true;
  ambient.muted = muted;
  narration.muted = muted;
  ambient.volume = speaking ? AMBIENT_DUCKED_VOLUME : AMBIENT_IDLE_VOLUME;
}

export function useSceneAudio(params: {
  ttsUri: string | null;
  soundUri: string | null;
  autoPlay?: boolean;
}) {
  const [muted, setMuted] = useState(false);

  const ttsPlayer = useAudioPlayer(params.ttsUri ?? null);
  const ambientPlayer = useAudioPlayer(params.soundUri ?? null);

  const ttsStatus = useAudioPlayerStatus(ttsPlayer);
  const ambientStatus = useAudioPlayerStatus(ambientPlayer);

  const autoPlayedKeyRef = useRef<string | null>(null);

  // Configure ambient looping & dynamic audio ducking while TTS speaks
  useEffect(() => {
    configurePlayers(ambientPlayer, ttsPlayer, muted, ttsStatus.playing);
  }, [ambientPlayer, ttsPlayer, muted, ttsStatus.playing]);

  // One-shot auto-play per unique scene asset pair (never re-triggers on status ticks)
  useEffect(() => {
    if (!params.autoPlay || muted) return;
    const key = `${params.ttsUri ?? ''}|${params.soundUri ?? ''}`;
    if (!key || key === '|' || autoPlayedKeyRef.current === key) return;
    autoPlayedKeyRef.current = key;

    if (params.soundUri) {
      try {
        ambientPlayer.play();
      } catch {
        // Ignore if source not yet loaded
      }
    }
    if (params.ttsUri) {
      try {
        ttsPlayer.seekTo(0);
        ttsPlayer.play();
      } catch {
        // Ignore
      }
    }
  }, [params.autoPlay, params.soundUri, params.ttsUri, muted, ambientPlayer, ttsPlayer]);

  const playScene = useCallback(() => {
    if (muted) setMuted(false);
    if (params.soundUri && !ambientPlayer.playing) {
      ambientPlayer.play();
    }
    if (params.ttsUri) {
      ttsPlayer.seekTo(0);
      ttsPlayer.play();
    }
  }, [muted, params.soundUri, params.ttsUri, ambientPlayer, ttsPlayer]);

  const stopAll = useCallback(() => {
    ttsPlayer.pause();
    ambientPlayer.pause();
  }, [ttsPlayer, ambientPlayer]);

  const toggleMute = useCallback(() => {
    if (!muted) stopAll();
    setMuted(!muted);
  }, [muted, stopAll]);

  return useMemo(
    () => ({
      muted,
      isTtsPlaying: ttsStatus.playing,
      isAmbientPlaying: ambientStatus.playing,
      playScene,
      stopAll,
      toggleMute,
    }),
    [muted, ttsStatus.playing, ambientStatus.playing, playScene, stopAll, toggleMute],
  );
}

export function useSingleAudioPlayer(uri: string | null) {
  const player = useAudioPlayer(uri ?? null);
  const status = useAudioPlayerStatus(player);

  const play = useCallback(() => {
    if (!uri) return;
    player.seekTo(0);
    player.play();
  }, [player, uri]);

  const pause = useCallback(() => {
    player.pause();
  }, [player]);

  const stop = useCallback(() => {
    player.pause();
    try {
      player.seekTo(0);
    } catch {
      // Ignore seek error if unloaded
    }
  }, [player]);

  const toggle = useCallback(() => {
    if (!uri) return;
    if (player.playing) {
      stop();
    } else {
      play();
    }
  }, [uri, player, stop, play]);

  return useMemo(
    () => ({
      loaded: status.isLoaded && player.isLoaded,
      playing: status.playing,
      play,
      pause,
      stop,
      toggle,
    }),
    [status.isLoaded, player, status.playing, play, pause, stop, toggle],
  );
}
