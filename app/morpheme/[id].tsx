import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { getDb } from '@/db/client';
import { getMorphemeById, type HydratedMorpheme } from '@/db/vocabRepo';
import { COLORS, RADIUS } from '@/theme/tokens';

const TYPE_LABEL: Record<string, string> = {
  prefix: '접두사',
  root: '어근',
  suffix: '접미사',
  stem: '어간',
  radical: '부수',
};

export default function MorphemeDetailScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const morphemeId = Number(params.id);
  const router = useRouter();

  const [item, setItem] = useState<(HydratedMorpheme & { unlockedOnDate: string | null }) | null>(
    null,
  );

  useEffect(() => {
    if (!Number.isFinite(morphemeId)) return;
    (async () => {
      const db = await getDb();
      const loaded = await getMorphemeById(db, morphemeId);
      setItem(loaded);
    })();
  }, [morphemeId]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={{ padding: 4 }}>
          <Ionicons name="chevron-back" size={22} color={COLORS.text} />
        </Pressable>
        <Text style={styles.topTitle}>어원 상세</Text>
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {!item ? (
          <Text style={styles.muted}>어원 정보를 불러오는 중...</Text>
        ) : (
          <>
            <View style={styles.card}>
              <View style={styles.row}>
                <Text style={styles.form}>{item.displayForm}</Text>
                <View style={styles.pill}>
                  <Text style={styles.pillText}>{TYPE_LABEL[item.type] ?? item.type}</Text>
                </View>
              </View>
              <Text style={styles.meaning}>{item.coreMeaning}</Text>
              <Text style={styles.meta}>
                정규화 키: {item.canonicalKey}
                {item.unlockedOnDate ? ` · 최초 해금: ${item.unlockedOnDate}` : ''}
              </Text>
              {item.allomorphs.length > 0 && (
                <Text style={styles.meta}>이형태(Allomorphs): {item.allomorphs.join(', ')}</Text>
              )}
            </View>

            {item.cognitiveNote ? (
              <View style={styles.card}>
                <Text style={styles.sectionTitle}>인지언어학적 원형 이미지</Text>
                <Text style={styles.body}>{item.cognitiveNote}</Text>
              </View>
            ) : null}

            <View style={styles.card}>
              <Text style={styles.sectionTitle}>
                이 어원이 연결된 내 단어 ({item.relatedWords.length}개)
              </Text>
              {item.relatedWords.length === 0 ? (
                <Text style={styles.muted}>아직 연결된 학습 단어가 없습니다.</Text>
              ) : (
                item.relatedWords.map((w) => (
                  <View key={w.id} style={styles.wordRow}>
                    <Text style={styles.wordLemma}>{w.lemma}</Text>
                    <Text style={styles.wordMeaning}>{w.coreMeaningKo}</Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  topTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  container: { padding: 16, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  form: { fontSize: 24, fontWeight: '800', color: COLORS.primary },
  pill: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: RADIUS.pill,
  },
  pillText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  meaning: { fontSize: 17, fontWeight: '700', color: COLORS.text },
  meta: { fontSize: 12, color: COLORS.textMuted },
  sectionTitle: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  body: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 21 },
  muted: { fontSize: 13, color: COLORS.textMuted },
  wordRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  wordLemma: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  wordMeaning: { fontSize: 14, color: COLORS.textSecondary },
});
