import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type { HydratedSceneCard } from '@/db/vocabRepo';
import { useSceneAudio } from '@/hooks/useSceneAudio';
import { COLORS, RADIUS } from '@/theme/tokens';

interface Props {
  scene: HydratedSceneCard;
  themeTitle?: string;
  autoPlay?: boolean;
  onRegenerate?: (part: 'image' | 'sound' | 'all') => Promise<void>;
}

function HighlightedSceneText({ text, lemmas }: { text: string; lemmas: string[] }) {
  if (lemmas.length === 0) {
    return <Text style={styles.sceneEn}>{text}</Text>;
  }
  const stems = lemmas
    .map((l) => (l.length > 4 ? l.slice(0, l.length - 1) : l))
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(\\b(?:${stems.join('|')})[a-zA-Z]*\\b)`, 'gi');
  const parts = text.split(regex);

  return (
    <Text style={styles.sceneEn}>
      {parts.map((part, idx) =>
        idx % 2 === 1 ? (
          <Text key={idx} style={styles.highlightWord}>
            {part}
          </Text>
        ) : (
          <Text key={idx}>{part}</Text>
        ),
      )}
    </Text>
  );
}

export function SceneCardView({ scene, themeTitle, autoPlay = false, onRegenerate }: Props) {
  const [busyPart, setBusyPart] = useState<'image' | 'sound' | 'all' | null>(null);
  const audio = useSceneAudio({
    ttsUri: scene.ttsUri,
    soundUri: scene.soundUri,
    autoPlay,
  });

  const handleRegen = async (part: 'image' | 'sound' | 'all') => {
    if (!onRegenerate || busyPart) return;
    setBusyPart(part);
    audio.stopAll();
    try {
      await onRegenerate(part);
    } catch (error) {
      Alert.alert('장면 생성 실패', String(error));
    } finally {
      setBusyPart(null);
    }
  };

  return (
    <View style={styles.wrapper}>
      <View style={styles.imageFrame}>
        {scene.imageUri ? (
          <Image source={{ uri: scene.imageUri }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.placeholder}>
            <Text style={styles.placeholderText}>장면 이미지 없음</Text>
          </View>
        )}
        <View style={styles.overlayTop}>
          <View style={styles.versionBadge}>
            <Text style={styles.versionText}>
              장면 카드 v{scene.version}
              {themeTitle ? ` · ${themeTitle}` : ''}
            </Text>
          </View>
        </View>
      </View>

      {/* Audio Ducking Player Bar */}
      <View style={styles.audioBar}>
        <Pressable style={styles.playBtn} onPress={audio.playScene}>
          <Ionicons
            name={audio.isTtsPlaying ? 'volume-high' : 'play'}
            size={18}
            color="#FFFFFF"
          />
          <Text style={styles.playBtnText}>
            {audio.isTtsPlaying ? '내레이션 재생 중...' : '장면 듣기 (환경음 + 발음)'}
          </Text>
        </Pressable>

        <Pressable
          style={[styles.muteBtn, audio.muted && styles.muteBtnActive]}
          onPress={audio.toggleMute}
        >
          <Ionicons
            name={audio.muted ? 'volume-mute' : 'ear-outline'}
            size={18}
            color={audio.muted ? COLORS.danger : COLORS.text}
          />
          <Text style={[styles.muteText, audio.muted && styles.muteTextActive]}>
            {audio.muted ? '음소거' : '자막/소리'}
          </Text>
        </Pressable>
      </View>

      {/* Scene Text + Word Pills */}
      <View style={styles.card}>
        <View style={styles.lemmaRow}>
          {scene.wordLemmas.map((lemma) => (
            <View key={lemma} style={styles.lemmaPill}>
              <Text style={styles.lemmaPillText}>{lemma}</Text>
            </View>
          ))}
        </View>

        <HighlightedSceneText text={scene.sceneText} lemmas={scene.wordLemmas} />
        <Text style={styles.sceneKo}>{scene.sceneTranslation}</Text>

        {scene.soundAttribution ? (
          <Text style={styles.attribution}>환경음: {scene.soundAttribution}</Text>
        ) : null}
      </View>

      {onRegenerate && (
        <View style={styles.regenRow}>
          {(
            [
              { part: 'image', label: '이미지 재생성' },
              { part: 'sound', label: '환경음 교체' },
              { part: 'all', label: '장면 전체 재생성' },
            ] as const
          ).map((item) => (
            <Pressable
              key={item.part}
              style={styles.regenBtn}
              onPress={() => handleRegen(item.part)}
              disabled={busyPart !== null}
            >
              {busyPart === item.part ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Text style={styles.regenBtnText}>{item.label}</Text>
              )}
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  imageFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  image: { width: '100%', height: '100%' },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  placeholderText: { color: COLORS.textMuted, fontSize: 13 },
  overlayTop: { position: 'absolute', left: 12, top: 12 },
  versionBadge: {
    backgroundColor: 'rgba(28, 27, 24, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADIUS.pill,
  },
  versionText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  audioBar: { flexDirection: 'row', gap: 8 },
  playBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 12,
  },
  playBtnText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  muteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  muteBtnActive: { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.danger },
  muteText: { fontSize: 12, fontWeight: '700', color: COLORS.text },
  muteTextActive: { color: COLORS.danger },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  lemmaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  lemmaPill: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  lemmaPillText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  sceneEn: { fontSize: 17, color: COLORS.text, lineHeight: 26 },
  highlightWord: { fontWeight: '800', color: COLORS.primary },
  sceneKo: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  attribution: { fontSize: 11, color: COLORS.textMuted, marginTop: 4 },
  regenRow: { flexDirection: 'row', gap: 8 },
  regenBtn: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 10,
    alignItems: 'center',
  },
  regenBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
});
