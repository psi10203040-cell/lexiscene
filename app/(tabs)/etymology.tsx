import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getDb } from '@/db/client';
import { listUnlockedMorphemes } from '@/db/vocabRepo';
import { COLORS, RADIUS } from '@/theme/tokens';
import type { Morpheme } from '@/types/domain';

type MorphemeListItem = Morpheme & { unlockedOnDate: string; wordCount: number };

const TYPE_LABEL: Record<string, string> = {
  prefix: '접두사',
  root: '어근',
  suffix: '접미사',
  stem: '어간',
  radical: '부수',
};

export default function EtymologyScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<MorphemeListItem[]>([]);

  const load = useCallback(async (search: string) => {
    const db = await getDb();
    const list = await listUnlockedMorphemes(db, search);
    setItems(list);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(query);
    }, [query, load]),
  );

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.container}>
      <TextInput
        style={styles.searchInput}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          void load(text);
        }}
        placeholder="어근·접사 또는 핵심 의미 검색 (예: tract, sub-, 끌다)"
        placeholderTextColor={COLORS.textMuted}
      />

      {items.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>아직 해금된 어원이 없습니다</Text>
          <Text style={styles.emptyDesc}>
            단어를 학습하면 접두사·어근·접미사가 정규화되어 이곳에 자동으로 쌓이고, 같은 어근을
            공유하는 단어들이 서로 연결됩니다.
          </Text>
        </View>
      ) : (
        items.map((item) => (
          <Pressable
            key={item.id}
            style={styles.card}
            onPress={() => router.push(`/morpheme/${item.id}`)}
          >
            <View style={styles.row}>
              <Text style={styles.form}>{item.displayForm}</Text>
              <View style={styles.pill}>
                <Text style={styles.pillText}>{TYPE_LABEL[item.type] ?? item.type}</Text>
              </View>
              <Text style={styles.wordCount}>연결 단어 {item.wordCount}개 ›</Text>
            </View>
            <Text style={styles.meaning}>{item.coreMeaning}</Text>
            {item.cognitiveNote ? (
              <Text style={styles.cognitive} numberOfLines={2}>
                {item.cognitiveNote}
              </Text>
            ) : null}
          </Pressable>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, gap: 12, paddingBottom: 32 },
  searchInput: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: COLORS.text,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    gap: 8,
  },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  emptyDesc: { fontSize: 14, color: COLORS.textSecondary, lineHeight: 20 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 6,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  form: { fontSize: 17, fontWeight: '800', color: COLORS.primary },
  pill: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
  },
  pillText: { fontSize: 11, fontWeight: '700', color: COLORS.primary },
  wordCount: { marginLeft: 'auto', fontSize: 12, color: COLORS.textMuted },
  meaning: { fontSize: 14, fontWeight: '600', color: COLORS.text },
  cognitive: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 19 },
});
