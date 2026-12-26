import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApp } from '@/context/AppContext';
import { COLORS, RADIUS } from '@/theme/tokens';
import type { CefrLevel } from '@/types/domain';

const CEFR_OPTIONS: Array<{ level: CefrLevel; label: string }> = [
  { level: 'A2', label: 'A2 기초' },
  { level: 'B1', label: 'B1 중급' },
  { level: 'B2', label: 'B2 중상급' },
  { level: 'C1', label: 'C1 고급' },
  { level: 'C2', label: 'C2 최상급' },
];

const INTEREST_PRESETS = ['일상', '기술/개발', '비즈니스', '여행', '심리/인문', '영화/소설', '뉴스/시사', '과학'];

export default function OnboardingScreen() {
  const { profile, saveProfile, saveProviders, updateSecret } = useApp();
  const router = useRouter();

  const [cefrLevel, setCefrLevel] = useState<CefrLevel>(profile?.cefrLevel ?? 'B1');
  const [dailyTarget, setDailyTarget] = useState<number>(profile?.dailyWordTarget ?? 10);
  const [interests, setInterests] = useState<string[]>(profile?.interests ?? ['일상', '기술/개발']);
  const [goalText, setGoalText] = useState<string>(
    profile?.goalText ?? '출퇴근길에 심상·어원으로 영어 어휘력 끌어올리기',
  );
  const [geminiKey, setGeminiKey] = useState('');
  const [cloudflareAccountId, setCloudflareAccountId] = useState('');
  const [cloudflareToken, setCloudflareToken] = useState('');
  const [freesoundKey, setFreesoundKey] = useState('');
  const [saving, setSaving] = useState(false);

  const toggleInterest = (tag: string) => {
    setInterests((prev) =>
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag],
    );
  };

  const handleFinish = async () => {
    setSaving(true);
    try {
      if (geminiKey.trim()) {
        await updateSecret('geminiApiKey', geminiKey.trim());
      }
      if (cloudflareToken.trim()) {
        await updateSecret('cloudflareApiToken', cloudflareToken.trim());
      }
      if (cloudflareAccountId.trim()) {
        await saveProviders({ cloudflareAccountId: cloudflareAccountId.trim() });
      }
      if (freesoundKey.trim()) {
        await updateSecret('freesoundApiKey', freesoundKey.trim());
      }
      await saveProfile({
        languageCode: 'en',
        cefrLevel,
        dailyWordTarget: dailyTarget,
        interests: interests.length > 0 ? interests : ['일상'],
        goalText: goalText.trim() || '실용 영어 어휘력 강화',
        onboardingCompleted: true,
      });
      router.replace('/(tabs)');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.eyebrow}>LEXISCENE · 시작 설정</Text>
        <Text style={styles.title}>심상 · 어원 · 반복으로{'\n'}단어를 장면에 새기세요</Text>
        <Text style={styles.subtitle}>
          AI가 매일 수준에 맞는 단어를 5개 테마 묶음으로 선정하고, 나만의 기억을 담은 장면 카드를
          만들어 드립니다.
        </Text>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>1. 현재 영어 수준 (CEFR)</Text>
          <View style={styles.chipRow}>
            {CEFR_OPTIONS.map((opt) => {
              const selected = cefrLevel === opt.level;
              return (
                <Pressable
                  key={opt.level}
                  onPress={() => setCefrLevel(opt.level)}
                  style={[styles.chip, selected && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>
                    {opt.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>2. 하루 목표 단어 수 (5단어 단위)</Text>
          <View style={styles.stepperRow}>
            <Pressable
              style={styles.stepperBtn}
              onPress={() => setDailyTarget((v) => Math.max(5, v - 5))}
            >
              <Text style={styles.stepperBtnText}>-5</Text>
            </Pressable>
            <View style={styles.stepperCenter}>
              <Text style={styles.stepperValue}>{dailyTarget}단어</Text>
              <Text style={styles.stepperSub}>장면 카드 {dailyTarget / 5}장 / 일</Text>
            </View>
            <Pressable
              style={styles.stepperBtn}
              onPress={() => setDailyTarget((v) => Math.min(40, v + 5))}
            >
              <Text style={styles.stepperBtnText}>+5</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>3. 관심 분야 & 목표</Text>
          <View style={styles.chipRow}>
            {INTEREST_PRESETS.map((tag) => {
              const selected = interests.includes(tag);
              return (
                <Pressable
                  key={tag}
                  onPress={() => toggleInterest(tag)}
                  style={[styles.chip, selected && styles.chipActive]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextActive]}>{tag}</Text>
                </Pressable>
              );
            })}
          </View>
          <TextInput
            style={styles.input}
            value={goalText}
            onChangeText={setGoalText}
            placeholder="학습 목표를 자유롭게 적어주세요"
            placeholderTextColor={COLORS.textMuted}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>4. 무료/구독 AI 키 빠른 연결 (선택 · 나중에 설정 가능)</Text>
          <Text style={styles.helper}>
            API 키는 기기 내부 암호화 저장소에만 보관됩니다. ChatGPT 구독 토큰은 시작 후 설정
            탭에서 붙여넣을 수 있습니다.
          </Text>
          <Text style={styles.label}>Gemini API Key (원어민 TTS 전용 · 무료 티어)</Text>
          <TextInput
            style={styles.input}
            value={geminiKey}
            onChangeText={setGeminiKey}
            placeholder="AIza..."
            placeholderTextColor={COLORS.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <Text style={styles.label}>Cloudflare Account ID (무료 이미지 생성)</Text>
          <TextInput
            style={styles.input}
            value={cloudflareAccountId}
            onChangeText={setCloudflareAccountId}
            placeholder="Cloudflare Account ID"
            placeholderTextColor={COLORS.textMuted}
            autoCapitalize="none"
          />
          <Text style={styles.label}>Cloudflare Workers AI API Token (무료 이미지 생성)</Text>
          <TextInput
            style={styles.input}
            value={cloudflareToken}
            onChangeText={setCloudflareToken}
            placeholder="Workers AI API Token"
            placeholderTextColor={COLORS.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <Text style={styles.label}>Freesound API Key (장면 카드 환경음/효과음)</Text>
          <TextInput
            style={styles.input}
            value={freesoundKey}
            onChangeText={setFreesoundKey}
            placeholder="Freesound API token"
            placeholderTextColor={COLORS.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
        </View>

        <Pressable
          style={[styles.primaryBtn, saving && styles.primaryBtnDisabled]}
          onPress={handleFinish}
          disabled={saving}
        >
          <Text style={styles.primaryBtnText}>{saving ? '저장 중...' : '학습 시작 준비 완료'}</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 20, gap: 16, paddingBottom: 40 },
  eyebrow: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.2,
    color: COLORS.primary,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: COLORS.text,
    lineHeight: 34,
  },
  subtitle: {
    fontSize: 14,
    color: COLORS.textSecondary,
    lineHeight: 21,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
  },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: COLORS.text },
  helper: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary, marginTop: 4 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: {
    backgroundColor: COLORS.primarySoft,
    borderColor: COLORS.primary,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary },
  chipTextActive: { color: COLORS.primary },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  stepperBtn: {
    width: 60,
    height: 44,
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperBtnText: { fontSize: 16, fontWeight: '700', color: COLORS.text },
  stepperCenter: { alignItems: 'center', flex: 1 },
  stepperValue: { fontSize: 22, fontWeight: '800', color: COLORS.primary },
  stepperSub: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: COLORS.text,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnDisabled: { opacity: 0.6 },
  primaryBtnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
