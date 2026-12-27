import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SceneCardView } from '@/components/SceneCardView';
import { WordFlashcardView, type FlashcardHandle } from '@/components/WordFlashcardView';
import { useApp } from '@/context/AppContext';
import { useAsyncAction } from '@/hooks/useAsyncAction';
import { getDb } from '@/db/client';
import {
  getLocalDateString,
  saveWordMemory,
  type HydratedSceneCard,
} from '@/db/vocabRepo';
import { createProviderBundle } from '@/providers/registry';
import {
  applyManualAgainOverride,
  finalizeQuizAndSelectSceneCards,
  prepareDailyQuiz,
  submitQuizAnswer,
  type QuizOutcomeEntry,
  type QuizQuestionItem,
} from '@/services/quizService';
import { COLORS, RADIUS } from '@/theme/tokens';

type Phase = 'loading' | 'question' | 'reveal' | 'scene_replay' | 'done';

export default function QuizSessionScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const targetDate = typeof params.date === 'string' && params.date ? params.date : getLocalDateString();
  const router = useRouter();
  const { profile, providerConfig, credentials, readiness, refreshAll } = useApp();

  const [phase, setPhase] = useState<Phase>('loading');
  const [sessionId, setSessionId] = useState<number>(0);
  const [questions, setQuestions] = useState<QuizQuestionItem[]>([]);
  const [todaySceneCards, setTodaySceneCards] = useState<HydratedSceneCard[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);

  const [answerText, setAnswerText] = useState('');
  const [usedHint, setUsedHint] = useState(false);
  const [currentOutcome, setCurrentOutcome] = useState<QuizOutcomeEntry | null>(null);
  const [outcomes, setOutcomes] = useState<QuizOutcomeEntry[]>([]);
  const [replayScenes, setReplayScenes] = useState<HydratedSceneCard[]>([]);
  const [replayIdx, setReplayIdx] = useState(0);

  const questionShownAtRef = useRef(0);
  const flashcard = useRef<FlashcardHandle>(null);
  const { busy, run } = useAsyncAction();
  const [loadError, setLoadError] = useState<string | null>(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!profile || !providerConfig || initializedRef.current) return;
    initializedRef.current = true;

    (async () => {
      const db = await getDb();
      const bundle = readiness.llmReady
        ? createProviderBundle(providerConfig, credentials)
        : undefined;
      const prepared = await prepareDailyQuiz({
        db,
        targetDate,
        dailyReviewCap: profile.dailyReviewCap,
        bundle,
      });
      setSessionId(prepared.sessionId);
      setQuestions(prepared.questions);
      setTodaySceneCards(prepared.todaySceneCards);
      questionShownAtRef.current = Date.now();
      setPhase(prepared.questions.length > 0 ? 'question' : 'done');
    })().catch((error) => setLoadError(error instanceof Error ? error.message : String(error)));
  }, [profile, providerConfig, credentials, readiness.llmReady, targetDate]);

  const currentQuestion = questions[currentIdx] ?? null;

  const handleSubmit = async (revealedAnswer = false) => {
    if (!currentQuestion) return;
    const db = await getDb();
    const responseMs = Math.max(200, Date.now() - questionShownAtRef.current);

    const outcome = await submitQuizAnswer({
      db,
      sessionId,
      question: currentQuestion,
      userAnswer: answerText,
      usedHint,
      revealedAnswer,
      responseMs,
    });
    setCurrentOutcome(outcome);
    setOutcomes((prev) => [...prev, outcome]);
    setPhase('reveal');
  };

  const handleManualAgain = async () => {
    if (!currentOutcome || currentOutcome.manualOverrideRating === 1) return;
    const db = await getDb();
    const updated = await applyManualAgainOverride({ db, outcome: currentOutcome });
    setCurrentOutcome(updated);
    setOutcomes((prev) =>
      prev.map((o) => (o.attemptId === updated.attemptId ? updated : o)),
    );
  };

  const handleNextQuestion = async () => {
    await flashcard.current?.saveMemory();
    if (currentIdx + 1 < questions.length) {
      setCurrentIdx(currentIdx + 1);
      setAnswerText('');
      setUsedHint(false);
      setCurrentOutcome(null);
      questionShownAtRef.current = Date.now();
      setPhase('question');
      return;
    }

    const db = await getDb();
    const selectedScenes = await finalizeQuizAndSelectSceneCards({
      db,
      sessionId,
      todaySceneCards,
      outcomes,
    });
    await refreshAll();

    if (selectedScenes.length > 0) {
      setReplayScenes(selectedScenes);
      setReplayIdx(0);
      setPhase('scene_replay');
    } else {
      setPhase('done');
    }
  };

  if (loadError) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Text selectable style={styles.doneSubtitle}>{loadError}</Text>
          <Pressable style={styles.primaryBtn} onPress={() => router.back()}>
            <Text style={styles.primaryBtnText}>돌아가기</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'loading') {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>오늘 단어와 FSRS 복습 단어로 빈칸 문제를 생성 중...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'done') {
    const correctTotal = outcomes.filter(
      (o) => o.isCorrect && o.manualOverrideRating !== 1,
    ).length;

    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.center}>
          <Ionicons name="checkmark-circle" size={56} color={COLORS.accent} />
          <Text style={styles.doneTitle}>
            {questions.length === 0 ? '풀이할 복습 단어가 없습니다' : '오늘의 복습 퀴즈 완료!'}
          </Text>
          {questions.length > 0 && (
            <Text style={styles.doneSubtitle}>
              {questions.length}문제 중 {correctTotal}문제 정답 · FSRS-7 다음 복습 주기가 갱신되었습니다.
            </Text>
          )}
          <Pressable style={styles.primaryBtn} onPress={() => router.replace('/(tabs)')}>
            <Text style={styles.primaryBtnText}>홈으로 돌아가기</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (phase === 'scene_replay') {
    const scene = replayScenes[replayIdx];
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.topBar}>
          <Text style={styles.topTitle}>
            마무리 장면 복습 ({replayIdx + 1} / {replayScenes.length})
          </Text>
          <Text style={styles.topSub}>오늘의 장면 + 오답/아슬아슬했던 복습 단어의 원래 장면</Text>
        </View>
        <ScrollView contentContainerStyle={styles.scroll}>
          {scene && <SceneCardView scene={scene} autoPlay />}
          <Pressable
            style={styles.primaryBtn}
            onPress={() => {
              if (replayIdx + 1 < replayScenes.length) {
                setReplayIdx(replayIdx + 1);
              } else {
                setPhase('done');
              }
            }}
          >
            <Text style={styles.primaryBtnText}>
              {replayIdx + 1 < replayScenes.length ? '다음 장면 카드' : '퀴즈 마무리하기'}
            </Text>
          </Pressable>
        </ScrollView>
      </SafeAreaView>
    );
  }

  const firstLetterHint = currentQuestion
    ? `${currentQuestion.expectedForms[0]?.slice(0, 2) ?? currentQuestion.word.lemma.slice(0, 2)}${'_'.repeat(
        Math.max(1, (currentQuestion.expectedForms[0]?.length ?? 3) - 2),
      )}`
    : '';

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <View style={styles.topRow}>
          <Pressable onPress={() => router.back()} style={{ padding: 4 }}>
            <Ionicons name="close" size={22} color={COLORS.text} />
          </Pressable>
          <Text style={styles.topTitle}>
            문제 {currentIdx + 1} / {questions.length}
          </Text>
          <View
            style={[
              styles.kindPill,
              currentQuestion?.isReviewWord ? styles.kindReview : styles.kindNew,
            ]}
          >
            <Text style={styles.kindText}>
              {currentQuestion?.isReviewWord ? 'FSRS 복습' : '오늘 신규'}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {phase === 'question' && currentQuestion && (
          <View style={styles.card}>
            <Text style={styles.promptLabel}>빈칸에 들어갈 영어 단어를 입력하세요</Text>
            <Text style={styles.promptSentence}>{currentQuestion.promptSentence}</Text>
            <Text style={styles.translationHint}>{currentQuestion.translationHint}</Text>

            {usedHint && (
              <View style={styles.hintBox}>
                <Text style={styles.hintText}>
                  힌트: {firstLetterHint} ({currentQuestion.word.partOfSpeech})
                </Text>
              </View>
            )}

            <TextInput
              style={styles.answerInput}
              value={answerText}
              onChangeText={setAnswerText}
              placeholder="영어 단어 입력"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              editable={!busy}
              onSubmitEditing={() => run(() => handleSubmit(false))}
            />

            <View style={styles.actionRow}>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => setUsedHint(true)}
                disabled={usedHint || busy}
              >
                <Text style={styles.secondaryBtnText}>첫 글자 힌트</Text>
              </Pressable>
              <Pressable style={styles.secondaryBtn} disabled={busy} onPress={() => run(() => handleSubmit(true))}>
                <Text style={styles.secondaryBtnText}>모르겠어요</Text>
              </Pressable>
            </View>

            <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => run(() => handleSubmit(false))}>
              <Text style={styles.primaryBtnText}>정답 확인</Text>
            </Pressable>
          </View>
        )}

        {phase === 'reveal' && currentQuestion && currentOutcome && (
          <>
            <View
              style={[
                styles.feedbackCard,
                currentOutcome.isCorrect ? styles.feedbackOk : styles.feedbackErr,
              ]}
            >
              <Text style={styles.feedbackTitle}>
                {currentOutcome.isCorrect ? '정답입니다!' : '오답 — 플래시카드로 다시 각인하세요'}
              </Text>
              <Text style={styles.feedbackBody}>{currentOutcome.grade.feedbackKo}</Text>
              <Text style={styles.feedbackMeta}>
                다음 FSRS 복습 예정:{' '}
                {currentOutcome.scheduledDays >= 1
                  ? `${currentOutcome.scheduledDays}일 후`
                  : '오늘 재학습'}
              </Text>

              {currentOutcome.isCorrect && currentOutcome.manualOverrideRating !== 1 && (
                <Pressable style={styles.overrideBtn} disabled={busy} onPress={() => run(handleManualAgain)}>
                  <Text style={styles.overrideBtnText}>
                    아슬아슬했어요 — ‘다시 볼래요(어려움)’로 보정
                  </Text>
                </Pressable>
              )}
              {currentOutcome.manualOverrideRating === 1 && (
                <Text style={styles.overrideDone}>‘다시 보기’로 수동 보정되었습니다.</Text>
              )}
            </View>

            <WordFlashcardView
              ref={flashcard}
              memoryEditable={!busy}
              key={currentQuestion.word.id}
              word={currentQuestion.word}
              onSaveMemory={async (text) => {
                const db = await getDb();
                await saveWordMemory(db, currentQuestion.word.id, text);
              }}
            />

            <Pressable style={styles.primaryBtn} disabled={busy} onPress={() => run(handleNextQuestion)}>
              <Text style={styles.primaryBtnText}>
                {currentIdx + 1 < questions.length
                  ? '다음 문제'
                  : '퀴즈 완료 및 장면 카드 복습'}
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
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  loadingText: { fontSize: 14, color: COLORS.textSecondary, textAlign: 'center' },
  topBar: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 2,
  },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  topTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text, flex: 1 },
  topSub: { fontSize: 12, color: COLORS.textMuted },
  kindPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: RADIUS.pill },
  kindNew: { backgroundColor: COLORS.primarySoft },
  kindReview: { backgroundColor: COLORS.warningSoft },
  kindText: { fontSize: 11, fontWeight: '700', color: COLORS.text },
  scroll: { padding: 16, gap: 14, paddingBottom: 44 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 12,
  },
  promptLabel: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  promptSentence: { fontSize: 20, fontWeight: '700', color: COLORS.text, lineHeight: 30 },
  translationHint: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  hintBox: { backgroundColor: COLORS.warningSoft, borderRadius: RADIUS.md, padding: 10 },
  hintText: { fontSize: 13, fontWeight: '700', color: COLORS.warning },
  answerInput: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    fontWeight: '600',
    color: COLORS.text,
  },
  actionRow: { flexDirection: 'row', gap: 8 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
  primaryBtn: {
    width: '100%',
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  feedbackCard: {
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    padding: 16,
    gap: 6,
  },
  feedbackOk: { backgroundColor: COLORS.accentSoft, borderColor: COLORS.accent },
  feedbackErr: { backgroundColor: COLORS.dangerSoft, borderColor: COLORS.danger },
  feedbackTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  feedbackBody: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  feedbackMeta: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  overrideBtn: {
    marginTop: 6,
    alignSelf: 'flex-start',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.pill,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  overrideBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.warning },
  overrideDone: { fontSize: 12, fontWeight: '700', color: COLORS.warning, marginTop: 4 },
  doneTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text, textAlign: 'center' },
  doneSubtitle: { fontSize: 14, color: COLORS.textSecondary, textAlign: 'center', lineHeight: 20 },
});
