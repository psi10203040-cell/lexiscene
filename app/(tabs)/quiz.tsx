import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useApp } from '@/context/AppContext';
import { getLocalDateString } from '@/db/vocabRepo';
import { COLORS, RADIUS } from '@/theme/tokens';

export default function QuizHubScreen() {
  const { dueReviewCount, profile, refreshAll } = useApp();
  const router = useRouter();
  const today = getLocalDateString();

  useFocusEffect(
    useCallback(() => {
      void refreshAll();
    }, [refreshAll]),
  );

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>FSRS-7 간격 반복</Text>
        <Text style={styles.title}>복습 대기 단어 {dueReviewCount}개</Text>
        <Text style={styles.desc}>
          일일 복습 상한은 현재 {profile?.dailyReviewCap ?? 25}개로 설정되어 있습니다. 오늘 새로
          배운 단어와 유효기간이 임박한 과거 단어를 이어서 출제합니다.
        </Text>

        <Pressable
          style={styles.primaryBtn}
          onPress={() => router.push(`/quiz/session?date=${today}`)}
        >
          <Ionicons name="pencil-outline" size={16} color="#FFFFFF" />
          <Text style={styles.primaryBtnText}>오늘의 단답형 빈칸 퀴즈 시작</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>퀴즈 채점 및 마무리 규칙</Text>
        <Text style={styles.desc}>
          • 오프라인 상태에서도 기존 예문 기반 빈칸 문제로 끊김 없이 진행{'\n'}• 시제·복수형 활용 및
          5글자 이상 1글자 오타는 관대하게 정답 처리{'\n'}• 정오답과 무관하게 기존 플래시카드 즉시
          노출 (원할 때 '다시 볼래요' 수동 보정){'\n'}• 퀴즈 종료 후 오늘의 장면 카드 + 오답/아슬아슬
          복습 단어의 원래 장면 카드만 선별 재노출
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, gap: 14 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
    gap: 10,
  },
  eyebrow: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  desc: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 14,
    marginTop: 4,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
