import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { COLORS, RADIUS } from '@/theme/tokens';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export function ChatGptTokenGuideModal({ visible, onClose }: Props) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.headerTitleRow}>
              <Ionicons name="help-circle" size={22} color={COLORS.primary} />
              <Text style={styles.title}>ChatGPT 구독 토큰 발급 · 연동 가이드</Text>
            </View>
            <Pressable onPress={onClose} style={{ padding: 4 }}>
              <Ionicons name="close" size={22} color={COLORS.text} />
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <View style={styles.introBox}>
              <Text style={styles.introText}>
                OpenAI API 키를 따로 결제하지 않고, 이미 사용 중인{' '}
                <Text style={styles.bold}>ChatGPT Plus / Pro / Go / Business 구독 한도</Text>를
                LexiScene에 연결하는 방법입니다. PC에서 <Text style={styles.bold}>최초 1회</Text>만
                실행하면 이후엔 스마트폰 단독으로 30일간 자동 갱신됩니다.
              </Text>
            </View>

            <View style={styles.stepCard}>
              <Text style={styles.stepBadge}>STEP 1</Text>
              <Text style={styles.stepTitle}>PC에서 1회 로그인 도우미 실행하기</Text>
              <Text style={styles.stepDesc}>
                LexiScene 프로젝트 폴더에서 터미널(Windows PowerShell 또는 macOS 터미널)을 열고 아래
                명령어를 실행하세요.
              </Text>
              <View style={styles.codeBox}>
                <Text style={styles.codeText} selectable>
                  node scripts/chatgpt-oauth-login.mjs
                </Text>
              </View>
              <Text style={styles.tipText}>
                💡 Windows에서 `npm run` 실행 시 스크립트 보안 오류가 뜬다면 위처럼 `node`로 바로
                실행하시면 오류 없이 열립니다.
              </Text>
            </View>

            <View style={styles.stepCard}>
              <Text style={styles.stepBadge}>STEP 2</Text>
              <Text style={styles.stepTitle}>브라우저에서 ChatGPT 로그인 및 권한 허용</Text>
              <Text style={styles.stepDesc}>
                • PC 브라우저가 자동으로 열리며 OpenAI 공식 로그인 페이지(`auth.openai.com`)가
                표시됩니다.{'\n'}• 구독 중인 본인 ChatGPT 계정으로 로그인하고{' '}
                <Text style={styles.bold}>LexiScene 권한 승인</Text>을 눌러주세요.{'\n'}• 브라우저가
                자동으로 열리지 않으면 터미널에 출력된 링크를 복사해 브라우저 주소창에 붙여넣으면
                됩니다.
              </Text>
            </View>

            <View style={styles.stepCard}>
              <Text style={styles.stepBadge}>STEP 3</Text>
              <Text style={styles.stepTitle}>발급된 토큰 JSON 복사해서 폰으로 옮기기</Text>
              <Text style={styles.stepDesc}>
                • 승인이 끝나면 브라우저 화면에{' '}
                <Text style={styles.bold}>[토큰 JSON 복사하기]</Text> 버튼이 나타납니다.{'\n'}•{' '}
                `{'{"accessToken":"...","refreshToken":"..."}'}` 형태의 한 줄 JSON 전체를 복사해
                메신저(나에게 보내기)나 클라우드 메모로 스마트폰에 옮겨주세요.
              </Text>
            </View>

            <View style={styles.stepCard}>
              <Text style={styles.stepBadge}>STEP 4</Text>
              <Text style={styles.stepTitle}>앱에 붙여넣고 연결 테스트하기</Text>
              <Text style={styles.stepDesc}>
                1. 이 안내 창을 닫고, 설정 화면의{' '}
                <Text style={styles.bold}>ChatGPT 구독 토큰 입력란</Text>에 JSON 전체를
                붙여넣습니다.{'\n'}2. <Text style={styles.bold}>[ChatGPT 구독 토큰 적용]</Text>을
                누르면 기기 암호화 저장소에 안전하게 보관됩니다.{'\n'}3. 설정 맨 아래의{' '}
                <Text style={styles.bold}>[텍스트 LLM 테스트]</Text>를 눌러 `성공`이 뜨면 모든
                준비가 완료됩니다!
              </Text>
            </View>

            <View style={styles.faqBox}>
              <Text style={styles.faqTitle}>자주 묻는 질문</Text>
              <Text style={styles.faqItem}>
                <Text style={styles.bold}>Q. 매일 PC를 켜야 하나요?</Text>
                {'\n'}아니요! 한 번만 적용하면 앱이 리프레시 토큰으로 30일간 자동 갱신합니다.
                만료되어 인증 오류가 뜰 때만 Step 1~4를 다시 실행하시면 됩니다.
              </Text>
              <Text style={styles.faqItem}>
                <Text style={styles.bold}>Q. 토큰이 외부 서버로 전송되나요?</Text>
                {'\n'}아니요. 토큰은 스마트폰의 암호화 저장소(Android Keystore / iOS Keychain)에만
                저장되며 OpenAI 공식 API와 직접 통신합니다.
              </Text>
              <Text style={styles.faqItem}>
                <Text style={styles.bold}>Q. TTS와 이미지도 ChatGPT 구독으로 되나요?</Text>
                {'\n'}• 텍스트 LLM: ChatGPT 구독 토큰 사용{'\n'}• 원어민 TTS: Gemini API 무료 티어 키
                필요{'\n'}• 이미지 생성: Cloudflare Workers AI 무료 토큰 필요
              </Text>
            </View>
          </ScrollView>

          <Pressable style={styles.closeBtn} onPress={onClose}>
            <Text style={styles.closeBtnText}>확인했어요</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    maxHeight: '88%',
    padding: 18,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.text, flexShrink: 1 },
  body: { gap: 12, paddingBottom: 12 },
  introBox: {
    backgroundColor: COLORS.primarySoft,
    borderRadius: RADIUS.md,
    padding: 13,
  },
  introText: { fontSize: 13, color: COLORS.text, lineHeight: 20 },
  bold: { fontWeight: '700', color: COLORS.text },
  stepCard: {
    backgroundColor: COLORS.bg,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 6,
  },
  stepBadge: {
    alignSelf: 'flex-start',
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  stepTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  stepDesc: { fontSize: 13, color: COLORS.textSecondary, lineHeight: 20 },
  codeBox: {
    backgroundColor: '#1C1B18',
    borderRadius: RADIUS.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 2,
  },
  codeText: {
    fontFamily: 'monospace',
    fontSize: 12,
    color: '#F8F9FA',
  },
  tipText: { fontSize: 12, color: COLORS.primary, lineHeight: 18, marginTop: 2 },
  faqBox: {
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADIUS.md,
    padding: 14,
    gap: 10,
  },
  faqTitle: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  faqItem: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 19 },
  closeBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  closeBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
