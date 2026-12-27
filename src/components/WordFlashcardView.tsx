import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { HydratedWordCard } from '@/db/vocabRepo';
import { useSingleAudioPlayer } from '@/hooks/useSceneAudio';
import { COLORS, RADIUS } from '@/theme/tokens';

const MORPHEME_TYPE_KO: Record<string, string> = {
  prefix: '접두사',
  root: '어근',
  suffix: '접미사',
  stem: '어간',
  radical: '부수',
};

export interface FlashcardHandle {
  saveMemory: () => Promise<void>;
}

interface Props {
  ref?: React.Ref<FlashcardHandle>;
  word: HydratedWordCard;
  memoryEditable?: boolean;
  onSaveMemory?: (text: string) => Promise<void>;
  onRegenerateImage?: () => Promise<void>;
  onRequestExampleTts?: (exampleId: number, sentence: string) => Promise<string | null>;
}

export function WordFlashcardView({
  ref,
  word,
  memoryEditable = true,
  onSaveMemory,
  onRegenerateImage,
  onRequestExampleTts,
}: Props) {
  const router = useRouter();
  const [memoryDraft, setMemoryDraft] = useState(word.memoryText);
  const [savedText, setSavedText] = useState<string | null>(null);
  const memorySaved = savedText === memoryDraft;
  const pendingSave = useRef<Promise<void> | null>(null);
  const lastSaved = useRef(word.memoryText.trim());
  const [regenBusy, setRegenBusy] = useState(false);
  const [activeExampleId, setActiveExampleId] = useState<number | null>(null);
  const [activeExampleAudioUri, setActiveExampleAudioUri] = useState<string | null>(null);
  const [loadingExampleId, setLoadingExampleId] = useState<number | null>(null);
  const pendingPlayUriRef = useRef<string | null>(null);

  const wordAudio = useSingleAudioPlayer(word.ttsUri);
  const exampleAudio = useSingleAudioPlayer(activeExampleAudioUri);
  // The parent keys each flashcard by word ID. Wait for the selected
  // native player to load instead of racing a fixed delay.
  const { loaded, play } = exampleAudio;
  useEffect(() => {
    if (!loaded || !activeExampleAudioUri || pendingPlayUriRef.current !== activeExampleAudioUri) {
      return;
    }
    pendingPlayUriRef.current = null;
    play();
  }, [activeExampleAudioUri, loaded, play]);

  // Keyboard blur and the next button may fire in either order. Flush the
  // latest draft before a card unmounts or the scene reads its memories.
  const saveMemory = async () => {
    if (!onSaveMemory) return;
    while (pendingSave.current) await pendingSave.current;
    if (memoryDraft.trim() === lastSaved.current) return;
    pendingSave.current = onSaveMemory(memoryDraft);
    try {
      await pendingSave.current;
      lastSaved.current = memoryDraft.trim();
      setSavedText(memoryDraft);
    } finally {
      pendingSave.current = null;
    }
  };
  React.useImperativeHandle(ref, () => ({ saveMemory }));

  const handleRegenImage = async () => {
    if (!onRegenerateImage || regenBusy) return;
    setRegenBusy(true);
    try {
      await onRegenerateImage();
    } catch (error) {
      Alert.alert('이미지 생성 실패', String(error));
    } finally {
      setRegenBusy(false);
    }
  };

  const handlePlayExample = async (exampleId: number, sentence: string, existingUri: string | null) => {
    // Tapping the currently playing example stops it cleanly
    if (activeExampleId === exampleId && exampleAudio.playing) {
      exampleAudio.stop();
      return;
    }

    // Stop headword pronunciation so audio never overlaps
    if (wordAudio.playing) {
      wordAudio.stop();
    }

    if (existingUri) {
      setActiveExampleId(exampleId);
      if (activeExampleAudioUri === existingUri) {
        exampleAudio.play();
      } else {
        pendingPlayUriRef.current = existingUri;
        setActiveExampleAudioUri(existingUri);
      }
      return;
    }

    if (!onRequestExampleTts || loadingExampleId !== null) return;
    setLoadingExampleId(exampleId);
    try {
      const uri = await onRequestExampleTts(exampleId, sentence);
      if (uri) {
        setActiveExampleId(exampleId);
        pendingPlayUriRef.current = uri;
        setActiveExampleAudioUri(uri);
      }
    } catch (error) {
      Alert.alert('예문 음성 생성 실패', String(error));
    } finally {
      setLoadingExampleId(null);
    }
  };

  return (
    <View style={styles.wrapper}>
      {/* Visual Imagery Card */}
      <View style={styles.imageBox}>
        {word.imageUri ? (
          <Image source={{ uri: word.imageUri }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.imagePlaceholder}>
            {word.mediaStatus !== 'failed' && (
              <ActivityIndicator size="small" color={COLORS.primary} />
            )}
            <Text style={styles.placeholderText}>
              {word.mediaStatus === 'failed' ? '이미지를 불러오지 못했습니다.' : '심상 이미지 생성 중...'}
            </Text>
          </View>
        )}
        {onRegenerateImage && (
          <Pressable
            style={styles.regenChip}
            onPress={handleRegenImage}
            disabled={regenBusy}
          >
            {regenBusy ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="refresh" size={14} color="#FFFFFF" />
                <Text style={styles.regenChipText}>이미지 재생성</Text>
              </>
            )}
          </Pressable>
        )}
      </View>

      {/* Headword + Native Pronunciation */}
      <View style={styles.card}>
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.lemma}>{word.lemma}</Text>
            <Text style={styles.meta}>
              {word.phonetic ? `${word.phonetic} · ` : ''}
              {word.partOfSpeech}
            </Text>
          </View>
          <Pressable
            style={[styles.ttsBtn, !word.ttsUri && styles.ttsBtnDisabled]}
            onPress={() => {
              if (exampleAudio.playing) exampleAudio.stop();
              wordAudio.toggle();
            }}
            disabled={!word.ttsUri}
          >
            <Ionicons
              name={wordAudio.playing ? 'stop-circle' : 'volume-medium-outline'}
              size={22}
              color={word.ttsUri ? COLORS.primary : COLORS.textMuted}
            />
          </Pressable>
        </View>
        <Text style={styles.meaning}>{word.coreMeaningKo}</Text>
      </View>

      {/* Etymology + Cognitive Linguistics + Cross-linked Words */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>어원 해부 & 인지언어학</Text>
        <Text style={styles.bodyText}>{word.etymologySummary}</Text>
        {word.cognitiveNuance ? (
          <View style={styles.nuanceBox}>
            <Text style={styles.nuanceLabel}>인지적 원형 이미지</Text>
            <Text style={styles.nuanceText}>{word.cognitiveNuance}</Text>
          </View>
        ) : null}

        {word.morphemes.length > 0 && (
          <View style={styles.morphemeList}>
            {word.morphemes.map((m) => (
              <Pressable
                key={m.id}
                style={styles.morphemeCard}
                onPress={() => router.push(`/morpheme/${m.id}`)}
              >
                <View style={styles.morphemeHead}>
                  <Text style={styles.morphemeForm}>{m.displayForm}</Text>
                  <Text style={styles.morphemeType}>{MORPHEME_TYPE_KO[m.type] ?? m.type}</Text>
                  <Text style={styles.morphemeMeaning}>{m.coreMeaning}</Text>
                </View>
                {m.cognitiveNote ? (
                  <Text style={styles.morphemeNote}>{m.cognitiveNote}</Text>
                ) : null}
                {m.relatedWords.length > 0 && (
                  <Text style={styles.relatedLine}>
                    연결된 내 단어:{' '}
                    {m.relatedWords.map((rw) => `${rw.lemma}(${rw.coreMeaningKo})`).join(', ')}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {/* 3 Examples with On-demand TTS */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>예문 3개 (탭하여 원어민 음성 재생 / 정지)</Text>
        {word.examples.map((ex, idx) => {
          const isLoading = loadingExampleId === ex.id;
          const isThisPlaying = activeExampleId === ex.id && exampleAudio.playing;
          return (
            <Pressable
              key={ex.id}
              style={styles.exampleRow}
              onPress={() => handlePlayExample(ex.id, ex.sentence, ex.ttsUri)}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={styles.exampleEn}>
                  {idx + 1}. {ex.sentence}
                </Text>
                <Text style={styles.exampleKo}>{ex.translation}</Text>
              </View>
              <View style={[styles.exampleSpeaker, isThisPlaying && styles.exampleSpeakerActive]}>
                {isLoading ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Ionicons
                    name={
                      isThisPlaying
                        ? 'stop-circle'
                        : ex.ttsUri
                          ? 'volume-high-outline'
                          : 'musical-note-outline'
                    }
                    size={18}
                    color={isThisPlaying || ex.ttsUri ? COLORS.primary : COLORS.textMuted}
                  />
                )}
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Personal Memory / Imagery Anchor */}
      <View style={styles.card}>
        <View style={styles.memHead}>
          <Text style={styles.sectionTitle}>나의 개인 경험 연결 (선택)</Text>
          {memorySaved && <Text style={styles.savedTag}>저장됨</Text>}
        </View>
        <Text style={styles.helperText}>
          이 단어와 떠오르는 내 경험을 짧게 적어두면(키보드 음성 받아쓰기 활용 추천), 5단어마다
          생성되는 장면 카드에 반영됩니다.
        </Text>
        <TextInput
          editable={memoryEditable}
          style={styles.memoryInput}
          value={memoryDraft}
          onChangeText={setMemoryDraft}
          onBlur={() => saveMemory().catch((error) => Alert.alert('메모 저장 실패', String(error)))}
          placeholder="예: 작년 비 오는 날 도쿄 카페에서 친구를 기다리던 순간..."
          placeholderTextColor={COLORS.textMuted}
          multiline
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: 12 },
  imageBox: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: RADIUS.lg,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  image: { width: '100%', height: '100%' },
  imagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  placeholderText: { fontSize: 13, color: COLORS.textMuted },
  regenChip: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(28, 27, 24, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  regenChipText: { color: '#FFFFFF', fontSize: 12, fontWeight: '600' },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  lemma: { fontSize: 28, fontWeight: '800', color: COLORS.text },
  meta: { fontSize: 13, color: COLORS.textMuted, marginTop: 2 },
  ttsBtn: {
    width: 48,
    height: 48,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ttsBtnDisabled: { backgroundColor: COLORS.surfaceMuted },
  meaning: { fontSize: 18, fontWeight: '700', color: COLORS.primary },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  bodyText: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  nuanceBox: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.md,
    padding: 12,
    gap: 4,
  },
  nuanceLabel: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  nuanceText: { fontSize: 13, color: COLORS.text, lineHeight: 19 },
  morphemeList: { gap: 8, marginTop: 2 },
  morphemeCard: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 4,
  },
  morphemeHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  morphemeForm: { fontSize: 15, fontWeight: '800', color: COLORS.primary },
  morphemeType: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    backgroundColor: COLORS.surfaceMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  morphemeMeaning: { fontSize: 13, fontWeight: '600', color: COLORS.text },
  morphemeNote: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 },
  relatedLine: { fontSize: 12, fontWeight: '600', color: COLORS.accent, marginTop: 2 },
  exampleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  exampleEn: { fontSize: 14, fontWeight: '600', color: COLORS.text, lineHeight: 20 },
  exampleKo: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
  exampleSpeaker: {
    width: 34,
    height: 34,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exampleSpeakerActive: {
    backgroundColor: COLORS.primarySoft,
  },
  memHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  savedTag: { fontSize: 12, fontWeight: '700', color: COLORS.accent },
  helperText: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  memoryInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    padding: 12,
    minHeight: 76,
    fontSize: 14,
    color: COLORS.text,
    textAlignVertical: 'top',
  },
});
