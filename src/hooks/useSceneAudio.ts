import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const AMBIENT_IDLE_VOLUME = 0.28;
const AMBIENT_DUCKED_VOLUME = 0.12;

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
    ambientPlayer.loop = true;
    ambientPlayer.muted = muted;
    ttsPlayer.muted = muted;
    ambientPlayer.volume = ttsStatus.playing ? AMBIENT_DUCKED_VOLUME : AMBIENT_IDLE_VOLUME;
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
    setMuted((prev) => {
      const next = !prev;
      if (next) {
        ttsPlayer.pause();
        ambientPlayer.pause();
      }
      return next;
    });
  }, [ttsPlayer, ambientPlayer]);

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
      playing: status.playing,
      play,
      pause,
      stop,
      toggle,
    }),
    [status.playing, play, pause, stop, toggle],
  );
}
