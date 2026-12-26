import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getDb } from '@/db/client';
import {
  getLocalDateString,
  getNewlyUnlockedMorphemesByDate,
  type HydratedMorpheme,
} from '@/db/vocabRepo';
import { COLORS, RADIUS } from '@/theme/tokens';

const TYPE_LABEL: Record<string, string> = {
  prefix: '접두사',
  root: '어근',
  suffix: '접미사',
  stem: '어간',
  radical: '부수',
};

export default function DailyEtymologySummaryScreen() {
  const params = useLocalSearchParams<{ date?: string }>();
  const targetDate = typeof params.date === 'string' && params.date ? params.date : getLocalDateString();
  const router = useRouter();

  const [morphemes, setMorphemes] = useState<HydratedMorpheme[]>([]);

  useEffect(() => {
    (async () => {
      const db = await getDb();
      const list = await getNewlyUnlockedMorphemesByDate(db, targetDate);
      setMorphemes(list);
    })();
  }, [targetDate]);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Text style={styles.eyebrow}>{targetDate} · 어원법 마무리</Text>
        <Text style={styles.title}>오늘 새로 해금된 접사 · 어근 ({morphemes.length}개)</Text>
        <Text style={styles.subtitle}>
          새롭게 연결된 어근과 인지적 이미지를 한 번 더 정리한 뒤, 바로 단답형 복습 퀴즈로
          기억을 각인시킵니다.
        </Text>

        {morphemes.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.body}>
              오늘 학습한 단어들의 어근은 이미 도감에 등록되어 있습니다. 바로 문제풀이로
              넘어가세요!
            </Text>
          </View>
        ) : (
          morphemes.map((m) => (
            <Pressable
              key={m.id}
              style={styles.card}
              onPress={() => router.push(`/morpheme/${m.id}`)}
            >
              <View style={styles.row}>
                <Text style={styles.form}>{m.displayForm}</Text>
                <View style={styles.pill}>
                  <Text style={styles.pillText}>{TYPE_LABEL[m.type] ?? m.type}</Text>
                </View>
              </View>
              <Text style={styles.meaning}>{m.coreMeaning}</Text>
              {m.cognitiveNote ? <Text style={styles.body}>{m.cognitiveNote}</Text> : null}
              {m.relatedWords.length > 0 && (
                <Text style={styles.related}>
                  연결 단어: {m.relatedWords.map((w) => w.lemma).join(', ')}
                </Text>
              )}
            </Pressable>
          ))
        )}

        <Pressable
          style={styles.primaryBtn}
          onPress={() => router.replace(`/quiz/session?date=${targetDate}`)}
        >
          <Text style={styles.primaryBtnText}>오늘의 빈칸 복습 퀴즈 시작</Text>
        </Pressable>

        <Pressable style={styles.ghostBtn} onPress={() => router.replace('/(tabs)')}>
          <Text style={styles.ghostBtnText}>홈으로 돌아가기</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 20, gap: 14, paddingBottom: 40 },
  eyebrow: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  title: { fontSize: 22, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  form: { fontSize: 18, fontWeight: '800', color: COLORS.primary },
  pill: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  pillText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  meaning: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  body: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
  related: { fontSize: 12, fontWeight: '600', color: COLORS.accent, marginTop: 2 },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  ghostBtn: { paddingVertical: 12, alignItems: 'center' },
  ghostBtnText: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '600' },
});
