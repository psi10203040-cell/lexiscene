import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SceneCardView } from '@/components/SceneCardView';
import { WordFlashcardView, type FlashcardHandle } from '@/components/WordFlashcardView';
import { useApp } from '@/context/AppContext';
import { getDb } from '@/db/client';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import {
  getHydratedDailyPack,
  getLocalDateString,
  markWordLearnedAndUnlockMorphemes,
  saveWordMemory,
  skipWordAsKnownAndPromoteBuffer,
  type HydratedDailyPack,
  type HydratedSceneCard,
} from '@/db/vocabRepo';
import { createProviderBundle } from '@/providers/registry';
import {
  ensureWordMedia,
  generateExampleTtsOnDemand,
  regenerateWordImage,
  runProgressivePackGeneration,
} from '@/services/packGenerator';
import {
  generateSceneCardForBatch,
  regenerateSceneCardPart,
} from '@/services/sceneGenerator';
import { COLORS, RADIUS } from '@/theme/tokens';

type ViewMode = 'word' | 'scene_wait' | 'scene_view';

export default function DailyStudyScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const targetDate = typeof params.date === 'string' && params.date ? params.date : getLocalDateString();
  const router = useRouter();
  const { profile, providerConfig, credentials, refreshAll } = useApp();

  const [pack, setPack] = useState<HydratedDailyPack | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>('오늘의 학습 팩을 불러오는 중...');
  const [bootError, setBootError] = useState<string | null>(null);

  const [batchIdx, setBatchIdx] = useState(0);
  const [wordIdx, setWordIdx] = useState(0);
  const [mode, setMode] = useState<ViewMode>('word');

  const [sceneStatusMsg, setSceneStatusMsg] = useState<string>('');
  const [readySceneToastBatchIdx, setReadySceneToastBatchIdx] = useState<number | null>(null);
  const [activeScene, setActiveScene] = useState<HydratedSceneCard | null>(null);
  const [skipping, setSkipping] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);

  const flashcard = useRef<FlashcardHandle>(null);
  const { busy, run } = useAsyncAction();
  const waitingBatch = useRef<number | null>(null);
  const startedGenRef = useRef(false);

  useEffect(() => {
    if (pack?.batches[batchIdx]?.activeWords[wordIdx]) return;
    if (bootError) return;
    const timer = setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [pack, bootError, batchIdx, wordIdx]);

  const reloadPack = useCallback(async () => {
    const db = await getDb();
    const loaded = await getHydratedDailyPack(db, targetDate);
    if (loaded) setPack(loaded);
    return loaded;
  }, [targetDate]);

  useEffect(() => {
    if (!profile || !providerConfig || startedGenRef.current) return;
    startedGenRef.current = true;

    (async () => {
      try {
        const db = await getDb();
        const existing = await getHydratedDailyPack(db, targetDate);
        if (existing && existing.packStatus === 'ready' && existing.batches.length >= Math.ceil(existing.targetWordCount / 5) &&
            existing.batches.every((b) => b.activeWords.length >= 5)) {
          setPack(existing);
          setStatusBanner(null);
          return;
        }
        if (existing) {
          setPack(existing);
        }

        const bundle = createProviderBundle(providerConfig, credentials);
        await runProgressivePackGeneration(db, profile, bundle, targetDate, (ev) => {
          if (ev.pack) setPack(ev.pack);
          setStatusBanner(ev.stage === 'done' ? null : ev.message);
        });
        await refreshAll();
      } catch (err) {
        setBootError(err instanceof Error ? err.message : String(err));
        setStatusBanner(null);
      }
    })();
  }, [profile, providerConfig, credentials, targetDate, refreshAll, retryNonce]);

  const currentBatch = pack?.batches[batchIdx] ?? null;
  const currentWord = currentBatch?.activeWords[wordIdx] ?? null;

  const totalBatches = Math.ceil((pack?.targetWordCount ?? 5) / 5);
  const previewing = activeScene && activeScene.batchId !== currentBatch?.id;

  const triggerAsyncSceneGeneration = useCallback(
    async (targetBatchId: number, targetBatchIdx: number) => {
      if (!providerConfig) return;
      try {
        const db = await getDb();
        const bundle = createProviderBundle(providerConfig, credentials);
        const created = await generateSceneCardForBatch(db, targetBatchId, bundle, (ev) => {
          if (waitingBatch.current === targetBatchId) setSceneStatusMsg(ev.message);
        });
        if (created) {
          if (waitingBatch.current === targetBatchId) {
            setActiveScene(created);
            setMode('scene_view');
          } else {
            setReadySceneToastBatchIdx(targetBatchIdx);
          }
        }
        await reloadPack();
        await refreshAll();
      } catch (err) {
        if (waitingBatch.current === targetBatchId) {
          setSceneStatusMsg(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [providerConfig, credentials, reloadPack, refreshAll],
  );

  const handleNextWord = async () => {
    if (!currentBatch || !currentWord) return;
    const db = await getDb();
    await flashcard.current?.saveMemory();
    await markWordLearnedAndUnlockMorphemes(db, currentWord.id, targetDate);

    // The first two words may be available before the rest of this batch.
    const isLastInBatch = wordIdx >= Math.max(5, currentBatch.activeWords.length) - 1;
    if (!isLastInBatch) {
      setWordIdx(wordIdx + 1);
      await reloadPack();
      return;
    }

    // Completed 5 words in batch -> immediately launch async Scene Card generation
    if (currentBatch.sceneCard && currentBatch.sceneCard.generationStatus === 'ready') {
      setActiveScene(currentBatch.sceneCard);
      setMode('scene_view');
      return;
    }

    setSceneStatusMsg('5개 단어와 개인 경험을 엮어 장면 카드를 생성하고 있어요...');
    waitingBatch.current = currentBatch.id;
    setMode('scene_wait');
    void triggerAsyncSceneGeneration(currentBatch.id, batchIdx);
  };

  const handleProceedNextBatchOrFinish = () => {
    if (!pack) return;
    if (previewing) {
      setActiveScene(null);
      setMode('word');
      return;
    }
    waitingBatch.current = null;
    if (batchIdx + 1 < totalBatches) {
      setBatchIdx(batchIdx + 1);
      setWordIdx(0);
      setActiveScene(null);
      setMode('word');
    } else {
      router.replace(`/etymology-summary/${targetDate}`);
    }
  };

  const handleSkipKnownWord = async () => {
    if (!currentWord || !providerConfig || skipping) return;
    setSkipping(true);
    try {
      const db = await getDb();
      const promoted = await skipWordAsKnownAndPromoteBuffer(db, currentWord.id);
      if (!promoted) {
        Alert.alert('여분 단어 없음', '이 테마의 여분 단어를 모두 사용했습니다. 다음 단어로 진행할게요.');
        await handleNextWord();
        return;
      }
      await reloadPack();
      const bundle = createProviderBundle(providerConfig, credentials);
      await ensureWordMedia(db, promoted, bundle).catch(() => promoted);
      await reloadPack();
    } finally {
      setSkipping(false);
    }
  };

  if (bootError && (!pack || !currentBatch || !currentWord)) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text style={styles.errorTitle}>학습 팩을 준비하지 못했습니다</Text>
          <Text style={styles.errorText}>{bootError}</Text>
          <View style={styles.errorBtnGroup}>
            <Pressable
              style={styles.errorPrimaryBtn}
              onPress={() => {
                setBootError(null);
                setElapsedSec(0);
                setStatusBanner('다시 시도하는 중...');
                startedGenRef.current = false;
                setRetryNonce((n) => n + 1);
              }}
            >
              <Text style={styles.primaryBtnText}>다시 시도</Text>
            </Pressable>
            <Pressable style={styles.errorSecondaryBtn} onPress={() => router.back()}>
              <Text style={styles.skipBtnText}>돌아가기</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!pack || !currentBatch || !currentWord) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.waitTitle}>{statusBanner ?? '첫 1~2번 단어를 준비하고 있어요...'}</Text>
          <Text style={styles.waitSub}>
            AI가 5단어 테마·어원·예문을 생성 중입니다 ({elapsedSec}초 경과)
          </Text>
          <View style={styles.errorBtnGroup}>
            <Pressable style={styles.errorSecondaryBtn} onPress={() => router.back()}>
              <Text style={styles.skipBtnText}>홈으로 돌아가기</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      {/* Top Bar */}
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={22} color={COLORS.text} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.topEyebrow}>
            {previewing ? '이전 장면 복습' : `배치 ${batchIdx + 1}/${totalBatches} · ${currentBatch.themeTitle}`}
          </Text>
          <Text style={styles.topTitle}>
            {mode === 'word'
              ? `단어 ${wordIdx + 1} / ${Math.max(5, currentBatch.activeWords.length)}`
              : mode === 'scene_wait'
                ? '5단어 미니 어원 요약 · 장면 생성 중'
                : '5단어 장면 카드'}
          </Text>
        </View>
      </View>

      {statusBanner && (
        <View style={styles.bgBanner}>
          <ActivityIndicator size="small" color={COLORS.primary} />
          <Text style={styles.bgBannerText}>{statusBanner}</Text>
        </View>
      )}

      {readySceneToastBatchIdx !== null && mode === 'word' && !busy && (
        <Pressable
          style={styles.toastBanner}
          onPress={() => run(async () => {
            await flashcard.current?.saveMemory();
            const loaded = await reloadPack();
            const targetScene = loaded?.batches[readySceneToastBatchIdx]?.sceneCard ?? null;
            setReadySceneToastBatchIdx(null);
            if (targetScene) {
              setActiveScene(targetScene);
              setMode('scene_view');
            }
          })}
        >
          <Ionicons name="sparkles" size={16} color="#FFFFFF" />
          <Text style={styles.toastText}>
            배치 {readySceneToastBatchIdx + 1} 장면 카드가 완성되었어요! 탭해서 감상하기
          </Text>
        </Pressable>
      )}

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {mode === 'word' && (
          <>
            <WordFlashcardView
              ref={flashcard}
              memoryEditable={!busy}
              key={currentWord.id}
              word={currentWord}
              onSaveMemory={async (text) => {
                const db = await getDb();
                await saveWordMemory(db, currentWord.id, text);
              }}
              onRegenerateImage={async () => {
                if (!providerConfig) return;
                const db = await getDb();
                const bundle = createProviderBundle(providerConfig, credentials);
                await regenerateWordImage(db, currentWord, bundle);
                await reloadPack();
              }}
              onRequestExampleTts={async (exampleId, sentence) => {
                if (!providerConfig) return null;
                const db = await getDb();
                const bundle = createProviderBundle(providerConfig, credentials);
                const uri = await generateExampleTtsOnDemand(db, exampleId, sentence, bundle);
                await reloadPack();
                return uri;
              }}
            />

            <View style={styles.bottomActions}>
              <Pressable
                style={styles.skipBtn}
                onPress={() => run(handleSkipKnownWord)}
                disabled={busy}
              >
                <Text style={styles.skipBtnText}>
                  {skipping ? '교체 중...' : '이미 알고 있음 (교체)'}
                </Text>
              </Pressable>
              <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => run(handleNextWord)}>
                <Text style={styles.primaryBtnText}>
                  {wordIdx < Math.max(5, currentBatch.activeWords.length) - 1
                    ? '다음 단어'
                    : '장면 카드 만들기'}
                </Text>
              </Pressable>
            </View>
          </>
        )}

        {mode === 'scene_wait' && (
          <View style={styles.waitCard}>
            <View style={styles.waitHeader}>
              <ActivityIndicator size="small" color={COLORS.primary} />
              <Text style={styles.waitStatusText}>{sceneStatusMsg}</Text>
            </View>
            <Text style={styles.recapHeading}>
              장면 카드가 그려지는 동안 방금 배운 5단어를 훑어보세요
            </Text>

            {currentBatch.activeWords.map((w, i) => (
              <View key={w.id} style={styles.recapRow}>
                <Text style={styles.recapWord}>
                  {i + 1}. {w.lemma} — {w.coreMeaningKo}
                </Text>
                <Text style={styles.recapEtym}>
                  {w.morphemes.length > 0
                    ? w.morphemes.map((m) => `${m.displayForm}(${m.coreMeaning})`).join(' + ')
                    : w.etymologySummary}
                </Text>
              </View>
            ))}

            <Pressable style={styles.secondaryBtn} onPress={handleProceedNextBatchOrFinish}>
              <Text style={styles.secondaryBtnText}>
                {batchIdx + 1 < totalBatches
                  ? '기다리지 않고 다음 5단어 먼저 학습 (완성 시 알림)'
                  : '하루 어원 정리로 먼저 이동하기'}
              </Text>
            </Pressable>
          </View>
        )}

        {mode === 'scene_view' && activeScene && (
          <>
            <SceneCardView
              scene={activeScene}
              themeTitle={pack.batches.find((batch) => batch.id === activeScene.batchId)?.themeTitle}
              autoPlay
              onRegenerate={async (part) => {
                if (!providerConfig) return;
                const db = await getDb();
                const bundle = createProviderBundle(providerConfig, credentials);
                const updated = await regenerateSceneCardPart(db, activeScene.batchId, part, bundle);
                if (updated) setActiveScene((scene) => scene?.id === activeScene.id ? updated : scene);
                await reloadPack();
              }}
            />

            <Pressable style={styles.primaryBtn} onPress={handleProceedNextBatchOrFinish}>
              <Text style={styles.primaryBtnText}>
                {previewing ? '학습 중인 단어로 돌아가기' : batchIdx + 1 < totalBatches
                  ? '다음 5단어 배치 시작'
                  : '하루 어원 정리로 이동'}
              </Text>
            </Pressable>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    backgroundColor: COLORS.surface,
  },
  backBtn: { padding: 4 },
  topEyebrow: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  topTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  bgBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  bgBannerText: { fontSize: 12, fontWeight: '600', color: COLORS.primary, flex: 1 },
  toastBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  toastText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', flex: 1 },
  scroll: { padding: 16, gap: 14, paddingBottom: 44 },
  bottomActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  skipBtn: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    justifyContent: 'center',
  },
  skipBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  primaryBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryBtn: {
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    paddingHorizontal: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  secondaryBtnText: { color: COLORS.primary, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  waitCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
  },
  waitHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  waitStatusText: { fontSize: 13, fontWeight: '700', color: COLORS.primary, flex: 1 },
  recapHeading: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  recapRow: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    padding: 12,
    gap: 4,
  },
  recapWord: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  recapEtym: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 18 },
  waitTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text, textAlign: 'center' },
  waitSub: { fontSize: 13, color: COLORS.textMuted, textAlign: 'center' },
  errorTitle: { fontSize: 18, fontWeight: '800', color: COLORS.danger },
  errorText: { fontSize: 13, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20 },
  errorBtnGroup: { width: '100%', gap: 10, marginTop: 12 },
  errorPrimaryBtn: {
    width: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  errorSecondaryBtn: {
    width: '100%',
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
});
