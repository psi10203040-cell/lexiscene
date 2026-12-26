# LexiScene

심상법 · 어원법 · 반복법(FSRS-7)을 결합한 온디바이스 AI 외국어 단어 암기 모바일 앱(React Native / Expo).

## 주요 기능
- **심상법**: 단어별 핵심 이미지 + 원어민 발음 TTS + 예문 3개(온디맨드 TTS) + 개인 경험 메모 → **5단어마다 개인 경험을 반영한 장면 카드**(16:9 이미지 + 환경음 덕킹 + 문장 내레이션)
- **어원법**: 정규화 형태소(접두사·어근·접미사) DB + 인지언어학 원형 이미지 해설 + 동일 어근 기존 학습 단어 자동 연결 + 하루 신규 해금 어원 정리 + 누적 어원 도감
- **반복법**: `ts-fsrs` (FSRS-7) + 관대한 단답형 빈칸 자동 채점 + 정오답 무관 플래시카드 즉시 피드백 + 퀴즈 종료 후 오늘의 장면 + 오답/아슬아슬 복습 단어의 원래 장면 선별 복습
- **유연한 AI 어댑터**:
  - 텍스트 LLM: ChatGPT 구독 OAuth (`gpt-6.2-sol` 등) · Gemini API · OpenAI API · Anthropic API
  - 이미지: Cloudflare Workers AI (`@cf/black-forest-labs/flux-1-schnell`, 무료 티어) + 한국어 프롬프트 자동 영문 번역
  - 원어민 TTS: Gemini 3.8 Flash / Flash-Lite TTS (AI Studio 무료 티어)
  - 장면 환경음: Freesound (무료)

## 빠른 시작

```bash
npm install
npm run start
```

### ChatGPT 구독 OAuth 1회 토큰 발급 (선택)
```bash
node scripts/chatgpt-oauth-login.mjs
```
발급된 JSON 토큰을 앱의 **설정 > 1. ChatGPT 구독 토큰 가져오기**에 붙여넣으면 30일간 자동 갱신됩니다.

## 검증 명령어

```bash
npm run typecheck
npm run test
```

## 팀 협업 안내
패치 제안(Pull Request) 및 브랜치 규칙은 [CONTRIBUTING.md](./CONTRIBUTING.md)를 참고해 주세요.
