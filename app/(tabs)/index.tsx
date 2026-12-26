import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useApp } from '@/context/AppContext';
import { getDb } from '@/db/client';
import { getLocalDateString } from '@/db/vocabRepo';
import { createProviderBundle } from '@/providers/registry';
import { prefetchFutureDailyPacks } from '@/services/packGenerator';
import { drainPendingJobs } from '@/services/sceneGenerator';
import { COLORS, RADIUS } from '@/theme/tokens';

function StatusBadge({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={[styles.badge, ok ? styles.badgeOk : styles.badgeWarn]}>
      <Ionicons
        name={ok ? 'checkmark-circle' : 'alert-circle'}
        size={14}
        color={ok ? COLORS.accent : COLORS.warning}
      />
      <Text style={[styles.badgeText, ok ? styles.badgeTextOk : styles.badgeTextWarn]}>
        {label}
      </Text>
    </View>
  );
}

export default function TodayStudyScreen() {
  const { profile, stats, dueReviewCount, readiness, providerConfig, credentials, refreshAll } =
    useApp();
  const router = useRouter();

  const [prefetchMsg, setPrefetchMsg] = useState<string | null>(null);
  const [syncingJobs, setSyncingJobs] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void refreshAll();
    }, [refreshAll]),
  );

  const today = getLocalDateString();
  const dailyTarget = profile?.dailyWordTarget ?? 10;
  const sceneCount = Math.floor(dailyTarget / 5);

  const handleStartToday = () => {
    if (!readiness.llmReady || !readiness.imageReady || !readiness.ttsReady) {
      Alert.alert(
        'AI 키 설정 필요',
        '설정 탭에서 최소한 LLM·이미지·TTS용 API 키(또는 Google OAuth)를 먼저 연결해 주세요.',
        [
          { text: '취소', style: 'cancel' },
          { text: '설정으로 이동', onPress: () => router.push('/(tabs)/settings') },
        ],
      );
      return;
    }
    router.push(`/study/${today}`);
  };

  const handlePrefetchTomorrow = async () => {
    if (!profile || !providerConfig || prefetchMsg) return;
    if (!readiness.llmReady || !readiness.imageReady || !readiness.ttsReady) {
      router.push('/(tabs)/settings');
      return;
    }

    setPrefetchMsg('내일 학습 팩 미리 생성을 시작합니다...');
    try {
      const db = await getDb();
      const bundle = createProviderBundle(providerConfig, credentials);
      const dates = await prefetchFutureDailyPacks(db, profile, bundle, today, 1, (msg) => {
        setPrefetchMsg(msg);
      });
      await refreshAll();
      Alert.alert('미리 생성 완료', `${dates.join(', ')} 학습 팩이 기기에 저장되었습니다.`);
    } catch (err) {
      Alert.alert('미리 생성 실패', err instanceof Error ? err.message : String(err));
    } finally {
      setPrefetchMsg(null);
    }
  };

  const handleDrainJobs = async () => {
    if (!providerConfig || syncingJobs) return;
    setSyncingJobs(true);
    try {
      const db = await getDb();
      const bundle = createProviderBundle(providerConfig, credentials);
      const res = await drainPendingJobs(db, bundle);
      await refreshAll();
      Alert.alert(
        '대기 작업 처리 완료',
        `성공 ${res.processed}건 / 실패 ${res.failed}건`,
      );
    } finally {
      setSyncingJobs(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.container}>
      <View style={styles.heroCard}>
        <Text style={styles.heroEyebrow}>
          {today} · {profile?.cefrLevel ?? 'B1'} · 하루 {dailyTarget}단어 (장면 {sceneCount}장)
        </Text>
        <Text style={styles.heroTitle}>오늘의 심상 · 어원 학습</Text>
        <Text style={styles.heroDesc}>
          1~2번 단어부터 5~10초 내에 먼저 시작하고, 학습하는 동안 나머지가 백그라운드에서 순차
          생성됩니다.
        </Text>

        <View style={styles.heroActions}>
          <Pressable style={styles.primaryBtn} onPress={handleStartToday}>
            <Ionicons name="play" size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>
              {readiness.llmReady ? '오늘 학습 시작하기' : '먼저 AI 키 설정하기'}
            </Text>
          </Pressable>

          <View style={styles.secondaryRow}>
            <Pressable
              style={[styles.secondaryBtn, Boolean(prefetchMsg) && styles.disabledBtn]}
              onPress={handlePrefetchTomorrow}
              disabled={Boolean(prefetchMsg)}
            >
              {prefetchMsg ? (
                <ActivityIndicator size="small" color={COLORS.primary} />
              ) : (
                <Ionicons name="cloud-download-outline" size={16} color={COLORS.primary} />
              )}
              <Text style={styles.secondaryBtnText}>내일 치 미리 생성</Text>
            </Pressable>

            <Pressable
              style={styles.secondaryBtn}
              onPress={() => router.push(`/etymology-summary/${today}`)}
            >
              <Ionicons name="git-branch-outline" size={16} color={COLORS.primary} />
              <Text style={styles.secondaryBtnText}>오늘 어원 정리</Text>
            </Pressable>
          </View>

          {prefetchMsg && <Text style={styles.progressText}>{prefetchMsg}</Text>}
        </View>
      </View>

      {stats.queuedJobs > 0 && (
        <Pressable
          style={styles.queueBanner}
          onPress={handleDrainJobs}
          disabled={syncingJobs}
        >
          {syncingJobs ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons name="sync-outline" size={18} color="#FFFFFF" />
          )}
          <Text style={styles.queueBannerText}>
            오프라인 대기 작업 {stats.queuedJobs}건 있음 · 탭해서 지금 생성 재시도
          </Text>
        </Pressable>
      )}

      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>AI 파이프라인 준비 상태</Text>
          <Pressable onPress={() => router.push('/(tabs)/settings')}>
            <Text style={styles.linkText}>설정 열기</Text>
          </Pressable>
        </View>
        <View style={styles.badgeGrid}>
          <StatusBadge label={`LLM (${providerConfig?.llmProvider ?? '-'})`} ok={readiness.llmReady} />
          <StatusBadge label="이미지 생성" ok={readiness.imageReady} />
          <StatusBadge label="원어민 TTS" ok={readiness.ttsReady} />
          <StatusBadge label="Freesound 환경음" ok={readiness.soundReady} />
        </View>
      </View>

      <View style={styles.statsGrid}>
        <View style={styles.statTile}>
          <Text style={styles.statValue}>{stats.totalLearnedWords}</Text>
          <Text style={styles.statLabel}>누적 학습 단어</Text>
        </View>
        <View style={styles.statTile}>
          <Text style={styles.statValue}>{stats.totalUnlockedMorphemes}</Text>
          <Text style={styles.statLabel}>해금된 어근·접사</Text>
        </View>
        <View style={styles.statTile}>
          <Text style={styles.statValue}>{stats.totalSceneCards}</Text>
          <Text style={styles.statLabel}>생성된 장면 카드</Text>
        </View>
        <Pressable style={styles.statTile} onPress={() => router.push(`/quiz/session?date=${today}`)}>
          <Text style={[styles.statValue, { color: COLORS.primary }]}>{dueReviewCount}</Text>
          <Text style={styles.statLabel}>오늘 복습 대기 ↗</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, gap: 14, paddingBottom: 32 },
  heroCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 20,
    gap: 10,
  },
  heroEyebrow: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  heroTitle: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  heroDesc: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  heroActions: { marginTop: 6, gap: 10 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  secondaryRow: { flexDirection: 'row', gap: 8 },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
  },
  disabledBtn: { opacity: 0.6 },
  secondaryBtnText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  progressText: { fontSize: 12, color: COLORS.primary, lineHeight: 18 },
  queueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.warning,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  queueBannerText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700', flex: 1 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  linkText: { fontSize: 13, fontWeight: '700', color: COLORS.primary },
  badgeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  badgeOk: { backgroundColor: COLORS.accentSoft },
  badgeWarn: { backgroundColor: COLORS.warningSoft },
  badgeText: { fontSize: 12, fontWeight: '600' },
  badgeTextOk: { color: COLORS.accent },
  badgeTextWarn: { color: COLORS.warning },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statTile: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 4,
  },
  statValue: { fontSize: 24, fontWeight: '800', color: COLORS.text },
  statLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textMuted },
});
