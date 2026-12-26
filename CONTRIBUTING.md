# LexiScene 기여 및 협업 가이드

팀원과 함께 안전하게 패치를 제안하고 리뷰하기 위한 GitHub Pull Request 워크플로우입니다.

## 1. 작업 시작 (브랜치 생성)
`main` 브랜치에 직접 커밋하지 않고, 기능/버그별 브랜치를 만들어 작업합니다.

```bash
git checkout main
git pull origin main
git checkout -b feat/your-feature-name   # 또는 fix/bug-name
```

## 2. 패치 전 필수 확인
커밋 및 PR 생성 전에 아래 두 명령어가 모두 통과하는지 확인해 주세요. (PR을 올리면 GitHub Actions CI에서도 자동 검증됩니다.)

```bash
npm run typecheck
npm run test
```

## 3. 주의사항 (보안)
- **절대 API 키, OAuth 토큰 JSON, 개인 학습 DB 백업 파일을 커밋하지 마세요.**
- 모든 키는 앱 실행 시 기기의 `expo-secure-store`에 저장됩니다.

## 4. Pull Request 제안
```bash
git add -A
git commit -m "fix: 예문 TTS 반복 재생 버그 수정"
git push -u origin feat/your-feature-name
```
GitHub 저장소에서 **Compare & pull request**를 눌러 변경 사항과 테스트 결과를 작성하면 팀원이 코드 리뷰 후 `main`에 병합합니다.
