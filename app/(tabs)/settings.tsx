import { Ionicons } from '@expo/vector-icons';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ChatGptTokenGuideModal } from '@/components/ChatGptTokenGuideModal';
import { ModelDropdown } from '@/components/ModelDropdown';
import { useApp } from '@/context/AppContext';
import { getDb } from '@/db/client';
import {
  CHATGPT_OAUTH_RESOURCE,
  CHATGPT_OAUTH_SCOPES,
  GEMINI_OAUTH_SCOPES,
  GOOGLE_OAUTH_DISCOVERY,
  hasChatGptPlanScope,
  OPENAI_OAUTH_DISCOVERY_FALLBACK,
  OPENAI_OAUTH_ISSUER,
  parseChatGptTokenBundle,
} from '@/providers/credentials';
import {
  fetchAvailableModels,
  getDefaultModelForImage,
  getDefaultModelForLLM,
  getDefaultModelForTTS,
  IMAGE_MODEL_PRESETS,
  LLM_MODEL_PRESETS,
  mergeModelOptions,
  TTS_MODEL_PRESETS,
  type ModelOption,
} from '@/providers/modelCatalog';
import { createProviderBundle } from '@/providers/registry';
import { GEMINI_TTS_VOICES } from '@/providers/tts/geminiTts';
import type { ConnectionTestResult } from '@/providers/types';
import {
  exportBackupToLocalFile,
  listLocalBackupFiles,
  restoreBackupFromUri,
} from '@/services/backupService';
import { COLORS, RADIUS } from '@/theme/tokens';
import type {
  CefrLevel,
  ImageProviderId,
  LLMProviderId,
  TTSProviderId,
} from '@/types/domain';

WebBrowser.maybeCompleteAuthSession();

const LLM_OPTIONS: Array<{ id: LLMProviderId; label: string }> = [
  { id: 'openai_oauth', label: 'ChatGPT 구독 (OAuth)' },
  { id: 'gemini_api', label: 'Gemini API' },
  { id: 'gemini_oauth', label: 'Gemini OAuth' },
  { id: 'openai_api', label: 'OpenAI API' },
  { id: 'anthropic_api', label: 'Anthropic API' },
];

const IMAGE_OPTIONS: Array<{ id: ImageProviderId; label: string }> = [
  { id: 'cloudflare_image', label: 'Cloudflare Workers AI (무료)' },
  { id: 'gemini_image', label: 'Gemini Nano Banana (유료)' },
  { id: 'openai_image', label: 'OpenAI 이미지 (유료)' },
];

const CEFR_LEVELS: CefrLevel[] = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];

type TestTarget = 'llm' | 'image' | 'tts' | 'sound';

export default function SettingsScreen() {
  const {
    profile,
    providerConfig,
    credentials,
    saveProfile,
    saveProviders,
    updateSecret,
    storeOAuthTokens,
    disconnectOAuth,
    storeOpenAiOAuthTokens,
    disconnectOpenAiOAuth,
    refreshAll,
  } = useApp();

  const [backupFiles, setBackupFiles] = useState<Array<{ name: string; uri: string }>>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [accountModels, setAccountModels] = useState<
    Record<'llm' | 'image' | 'tts', ModelOption[]>
  >({
    llm: [],
    image: [],
    tts: [],
  });

  const [geminiApiKey, setGeminiApiKey] = useState(credentials.geminiApiKey);
  const [openaiApiKey, setOpenaiApiKey] = useState(credentials.openaiApiKey);
  const [anthropicApiKey, setAnthropicApiKey] = useState(credentials.anthropicApiKey);
  const [cloudflareApiToken, setCloudflareApiToken] = useState(credentials.cloudflareApiToken);
  const [freesoundApiKey, setFreesoundApiKey] = useState(credentials.freesoundApiKey);

  const [llmModel, setLlmModel] = useState(providerConfig?.llmModel ?? 'gpt-6.2-sol');
  const [imageModel, setImageModel] = useState(
    providerConfig?.imageModel ?? '@cf/black-forest-labs/flux-1-schnell',
  );
  const [ttsModel, setTtsModel] = useState(providerConfig?.ttsModel ?? 'gemini-3.8-flash-tts');
  const [cloudflareAccountId, setCloudflareAccountId] = useState(
    providerConfig?.cloudflareAccountId ?? '',
  );
  const [oauthClientId, setOauthClientId] = useState(providerConfig?.googleOAuthClientId ?? '');
  const [openaiOAuthClientId, setOpenaiOAuthClientId] = useState(
    providerConfig?.openaiOAuthClientId ?? '',
  );
  const [chatGptTokenPaste, setChatGptTokenPaste] = useState('');
  const [tokenGuideOpen, setTokenGuideOpen] = useState(false);
  const [goalText, setGoalText] = useState(profile?.goalText ?? '');

  const [testing, setTesting] = useState<TestTarget | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<TestTarget, ConnectionTestResult>>>(
    {},
  );

  useEffect(() => {
    setGeminiApiKey(credentials.geminiApiKey);
    setOpenaiApiKey(credentials.openaiApiKey);
    setAnthropicApiKey(credentials.anthropicApiKey);
    setCloudflareApiToken(credentials.cloudflareApiToken);
    setFreesoundApiKey(credentials.freesoundApiKey);
  }, [credentials]);

  useEffect(() => {
    if (!providerConfig) return;
    setLlmModel(providerConfig.llmModel);
    setImageModel(providerConfig.imageModel);
    setTtsModel(providerConfig.ttsModel);
    setCloudflareAccountId(providerConfig.cloudflareAccountId);
    setOauthClientId(providerConfig.googleOAuthClientId);
    setOpenaiOAuthClientId(providerConfig.openaiOAuthClientId);
  }, [providerConfig]);

  useEffect(() => {
    if (profile) {
      setGoalText(profile.goalText);
    }
    setBackupFiles(listLocalBackupFiles());
  }, [profile]);

  const redirectUri = AuthSession.makeRedirectUri({ scheme: 'lexiscene', path: 'oauth' });
  const openaiRedirectUri = AuthSession.makeRedirectUri({
    scheme: 'lexiscene',
    path: 'oauth-openai',
  });
  const openaiDiscovery =
    AuthSession.useAutoDiscovery(OPENAI_OAUTH_ISSUER) ?? OPENAI_OAUTH_DISCOVERY_FALLBACK;

  const [authRequest, authResponse, promptAsync] = AuthSession.useAuthRequest(
    {
      clientId: oauthClientId.trim() || 'UNCONFIGURED_CLIENT_ID',
      scopes: GEMINI_OAUTH_SCOPES,
      redirectUri,
      usePKCE: true,
      extraParams: { access_type: 'offline', prompt: 'consent' },
    },
    GOOGLE_OAUTH_DISCOVERY,
  );

  const [openaiAuthRequest, openaiAuthResponse, promptOpenAiAsync] = AuthSession.useAuthRequest(
    {
      clientId: openaiOAuthClientId.trim() || 'UNCONFIGURED_OPENAI_CLIENT_ID',
      scopes: CHATGPT_OAUTH_SCOPES,
      redirectUri: openaiRedirectUri,
      usePKCE: true,
      extraParams: { resource: CHATGPT_OAUTH_RESOURCE },
    },
    openaiDiscovery,
  );

  useEffect(() => {
    if (openaiAuthResponse?.type !== 'success' || !openaiAuthResponse.params.code) return;
    const code = openaiAuthResponse.params.code;
    const verifier = openaiAuthRequest?.codeVerifier;
    if (!openaiOAuthClientId.trim() || !verifier) return;

    (async () => {
      try {
        const tokenRes = await AuthSession.exchangeCodeAsync(
          {
            clientId: openaiOAuthClientId.trim(),
            code,
            redirectUri: openaiRedirectUri,
            extraParams: {
              code_verifier: verifier,
              resource: CHATGPT_OAUTH_RESOURCE,
            },
          },
          openaiDiscovery,
        );
        if (tokenRes.accessToken) {
          const grantedScope = tokenRes.scope ?? '';
          await storeOpenAiOAuthTokens({
            accessToken: tokenRes.accessToken,
            refreshToken: tokenRes.refreshToken,
            expiresInSec: tokenRes.expiresIn,
            scope: grantedScope,
          });
          await saveProviders({
            llmProvider: 'openai_oauth',
            llmModel: getDefaultModelForLLM('openai_oauth'),
            openaiOAuthClientId: openaiOAuthClientId.trim(),
          });
          if (hasChatGptPlanScope(grantedScope)) {
            Alert.alert(
              'ChatGPT 구독 연결 완료',
              'ChatGPT 구독 사용량(chatgpt.tokens.use.direct)이 연결되었습니다. LLM·이미지 프로바이더도 자동으로 맞췄습니다.',
            );
          } else {
            Alert.alert(
              'ChatGPT 로그인 완료 (구독 권한 미포함)',
              '로그인은 되었으나 chatgpt.tokens.use.direct 권한이 부여되지 않았습니다. Plus/Pro 구독 여부와 권한 동의를 확인해 주세요.',
            );
          }
        }
      } catch (err) {
        Alert.alert(
          'ChatGPT OAuth 토큰 교환 실패',
          err instanceof Error ? err.message : '다시 시도해 주세요.',
        );
      }
    })();
  }, [
    openaiAuthResponse,
    openaiAuthRequest,
    openaiOAuthClientId,
    openaiRedirectUri,
    openaiDiscovery,
    storeOpenAiOAuthTokens,
    saveProviders,
  ]);

  useEffect(() => {
    if (authResponse?.type !== 'success' || !authResponse.params.code) return;
    const code = authResponse.params.code;
    const verifier = authRequest?.codeVerifier;
    if (!oauthClientId.trim() || !verifier) return;

    (async () => {
      try {
        const tokenRes = await AuthSession.exchangeCodeAsync(
          {
            clientId: oauthClientId.trim(),
            code,
            redirectUri,
            extraParams: { code_verifier: verifier },
          },
          GOOGLE_OAUTH_DISCOVERY,
        );
        if (tokenRes.accessToken) {
          await storeOAuthTokens({
            accessToken: tokenRes.accessToken,
            refreshToken: tokenRes.refreshToken,
            expiresInSec: tokenRes.expiresIn,
          });
          Alert.alert('Google OAuth 연결 완료', 'Gemini OAuth 토큰이 안전하게 저장되었습니다.');
        }
      } catch (err) {
        Alert.alert(
          'OAuth 토큰 교환 실패',
          err instanceof Error ? err.message : '다시 시도해 주세요.',
        );
      }
    })();
  }, [authResponse, authRequest, oauthClientId, redirectUri, storeOAuthTokens]);

  if (!profile || !providerConfig) return null;

  const handleImportChatGptToken = async () => {
    try {
      const parsed = parseChatGptTokenBundle(chatGptTokenPaste);
      await storeOpenAiOAuthTokens({
        accessToken: parsed.accessToken,
        refreshToken: parsed.refreshToken,
        expiresInSec: parsed.expiresInSec,
        scope: parsed.scope,
      });
      const nextModel = getDefaultModelForLLM('openai_oauth');
      setLlmModel(nextModel);
      if (parsed.clientId) {
        setOpenaiOAuthClientId(parsed.clientId);
      }
      await saveProviders({
        llmProvider: 'openai_oauth',
        llmModel: nextModel,
        ...(parsed.clientId ? { openaiOAuthClientId: parsed.clientId } : {}),
      });
      setChatGptTokenPaste('');
      Alert.alert(
        'ChatGPT 구독 토큰 적용 완료',
        parsed.refreshToken
          ? '토큰이 암호화 저장되었으며 30일간 자동 갱신됩니다. 아래에서 LLM 연결 테스트를 눌러보세요!'
          : '토큰이 암호화 저장되었습니다. 아래에서 LLM 연결 테스트를 눌러보세요!',
      );
    } catch (err) {
      Alert.alert('토큰 적용 실패', err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveKeys = async () => {
    let importedClientId: string | undefined;
    if (chatGptTokenPaste.trim()) {
      try {
        const parsed = parseChatGptTokenBundle(chatGptTokenPaste);
        await storeOpenAiOAuthTokens({
          accessToken: parsed.accessToken,
          refreshToken: parsed.refreshToken,
          expiresInSec: parsed.expiresInSec,
          scope: parsed.scope,
        });
        importedClientId = parsed.clientId;
        if (parsed.clientId) {
          setOpenaiOAuthClientId(parsed.clientId);
        }
        setChatGptTokenPaste('');
      } catch (err) {
        Alert.alert('ChatGPT 토큰 형식 오류', err instanceof Error ? err.message : String(err));
        return;
      }
    }

    await Promise.all([
      updateSecret('geminiApiKey', geminiApiKey),
      updateSecret('openaiApiKey', openaiApiKey),
      updateSecret('anthropicApiKey', anthropicApiKey),
      updateSecret('cloudflareApiToken', cloudflareApiToken),
      updateSecret('freesoundApiKey', freesoundApiKey),
      saveProviders({
        llmModel: llmModel.trim() || providerConfig.llmModel,
        imageModel: imageModel.trim() || providerConfig.imageModel,
        ttsModel: ttsModel.trim() || providerConfig.ttsModel,
        cloudflareAccountId: cloudflareAccountId.trim(),
        googleOAuthClientId: oauthClientId.trim(),
        openaiOAuthClientId: (importedClientId ?? openaiOAuthClientId).trim(),
      }),
    ]);
    Alert.alert('저장 완료', 'API 키와 모델 설정이 기기에 안전하게 저장되었습니다.');
  };

  const runTest = async (target: TestTarget) => {
    setTesting(target);
    try {
      const effectiveConfig = {
        ...providerConfig,
        llmModel: llmModel.trim() || providerConfig.llmModel,
        imageModel: imageModel.trim() || providerConfig.imageModel,
        ttsModel: ttsModel.trim() || providerConfig.ttsModel,
        cloudflareAccountId: cloudflareAccountId.trim(),
      };
      const effectiveCreds = {
        ...credentials,
        geminiApiKey: geminiApiKey.trim(),
        openaiApiKey: openaiApiKey.trim(),
        anthropicApiKey: anthropicApiKey.trim(),
        cloudflareApiToken: cloudflareApiToken.trim(),
        freesoundApiKey: freesoundApiKey.trim(),
      };
      const bundle = createProviderBundle(effectiveConfig, effectiveCreds);
      const result = await bundle[target].testConnection();
      setTestResults((prev) => ({ ...prev, [target]: result }));
    } finally {
      setTesting(null);
    }
  };

  const handleRefreshModels = async (modality: 'llm' | 'image' | 'tts') => {
    const effectiveConfig = {
      ...providerConfig,
      cloudflareAccountId: cloudflareAccountId.trim(),
    };
    const effectiveCreds = {
      ...credentials,
      geminiApiKey: geminiApiKey.trim(),
      openaiApiKey: openaiApiKey.trim(),
      anthropicApiKey: anthropicApiKey.trim(),
      cloudflareApiToken: cloudflareApiToken.trim(),
      freesoundApiKey: freesoundApiKey.trim(),
    };
    const fetched = await fetchAvailableModels({
      modality,
      config: effectiveConfig,
      creds: effectiveCreds,
    });
    setAccountModels((prev) => ({ ...prev, [modality]: fetched }));
  };

  const llmDropdownOptions = mergeModelOptions(
    LLM_MODEL_PRESETS[providerConfig.llmProvider],
    accountModels.llm,
  );
  const imageDropdownOptions = mergeModelOptions(
    IMAGE_MODEL_PRESETS[providerConfig.imageProvider],
    accountModels.image,
  );
  const ttsDropdownOptions = mergeModelOptions(
    TTS_MODEL_PRESETS[providerConfig.ttsProvider],
    accountModels.tts,
  );

  const oauthConnected = Boolean(credentials.geminiOAuthAccessToken);
  const openaiOAuthConnected = Boolean(credentials.openaiOAuthAccessToken);
  const chatGptPlanActive =
    openaiOAuthConnected && hasChatGptPlanScope(credentials.openaiOAuthGrantedScope);

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>학습 프로필</Text>
        <Text style={styles.label}>CEFR 레벨</Text>
        <View style={styles.chipRow}>
          {CEFR_LEVELS.map((lvl) => (
            <Pressable
              key={lvl}
              onPress={() => saveProfile({ cefrLevel: lvl })}
              style={[styles.chip, profile.cefrLevel === lvl && styles.chipActive]}
            >
              <Text style={[styles.chipText, profile.cefrLevel === lvl && styles.chipTextActive]}>
                {lvl}
              </Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.rowBetween}>
          <Text style={styles.label}>하루 신규 목표 (5단어 단위)</Text>
          <View style={styles.inlineStepper}>
            <Pressable
              style={styles.smallBtn}
              onPress={() => saveProfile({ dailyWordTarget: Math.max(5, profile.dailyWordTarget - 5) })}
            >
              <Text style={styles.smallBtnText}>-5</Text>
            </Pressable>
            <Text style={styles.inlineValue}>{profile.dailyWordTarget}개</Text>
            <Pressable
              style={styles.smallBtn}
              onPress={() => saveProfile({ dailyWordTarget: Math.min(40, profile.dailyWordTarget + 5) })}
            >
              <Text style={styles.smallBtnText}>+5</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.rowBetween}>
          <Text style={styles.label}>일일 FSRS 복습 상한</Text>
          <View style={styles.inlineStepper}>
            <Pressable
              style={styles.smallBtn}
              onPress={() => saveProfile({ dailyReviewCap: Math.max(5, profile.dailyReviewCap - 5) })}
            >
              <Text style={styles.smallBtnText}>-5</Text>
            </Pressable>
            <Text style={styles.inlineValue}>{profile.dailyReviewCap}개</Text>
            <Pressable
              style={styles.smallBtn}
              onPress={() => saveProfile({ dailyReviewCap: Math.min(100, profile.dailyReviewCap + 5) })}
            >
              <Text style={styles.smallBtnText}>+5</Text>
            </Pressable>
          </View>
        </View>

        <Text style={styles.label}>학습 목표 메모</Text>
        <TextInput
          style={styles.input}
          value={goalText}
          onChangeText={setGoalText}
          onBlur={() => saveProfile({ goalText })}
          placeholder="예: 영어 논문과 기술 문서 어휘 강화"
          placeholderTextColor={COLORS.textMuted}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>AI 프로바이더 어댑터 선택</Text>

        <Text style={styles.label}>텍스트 LLM</Text>
        <View style={styles.chipRow}>
          {LLM_OPTIONS.map((opt) => (
            <Pressable
              key={opt.id}
              onPress={() => {
                const nextModel = getDefaultModelForLLM(opt.id);
                setLlmModel(nextModel);
                setAccountModels((prev) => ({ ...prev, llm: [] }));
                saveProviders({ llmProvider: opt.id, llmModel: nextModel });
              }}
              style={[styles.chip, providerConfig.llmProvider === opt.id && styles.chipActive]}
            >
              <Text
                style={[
                  styles.chipText,
                  providerConfig.llmProvider === opt.id && styles.chipTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <ModelDropdown
          title="텍스트 LLM"
          selectedModel={llmModel}
          options={llmDropdownOptions}
          onSelect={(id) => {
            setLlmModel(id);
            saveProviders({ llmModel: id });
          }}
          onRefreshFromAccount={() => handleRefreshModels('llm')}
        />

        <Text style={styles.label}>이미지 생성</Text>
        <View style={styles.chipRow}>
          {IMAGE_OPTIONS.map((opt) => (
            <Pressable
              key={opt.id}
              onPress={() => {
                const nextModel = getDefaultModelForImage(opt.id);
                setImageModel(nextModel);
                setAccountModels((prev) => ({ ...prev, image: [] }));
                saveProviders({ imageProvider: opt.id, imageModel: nextModel });
              }}
              style={[styles.chip, providerConfig.imageProvider === opt.id && styles.chipActive]}
            >
              <Text
                style={[
                  styles.chipText,
                  providerConfig.imageProvider === opt.id && styles.chipTextActive,
                ]}
              >
                {opt.label}
              </Text>
            </Pressable>
          ))}
        </View>
        <ModelDropdown
          title="이미지 생성"
          selectedModel={imageModel}
          options={imageDropdownOptions}
          onSelect={(id) => {
            setImageModel(id);
            saveProviders({ imageModel: id });
          }}
          onRefreshFromAccount={() => handleRefreshModels('image')}
        />

        <Text style={styles.label}>원어민 음성 (TTS · Gemini API 키 전용)</Text>
        <Text style={styles.helper}>
          TTS는 무료 티어를 지원하는 Gemini 3.8 TTS 전용으로 동작합니다. (GPT 구독 토큰 불가)
        </Text>
        <View style={styles.chipRow}>
          {GEMINI_TTS_VOICES.map((voice) => (
            <Pressable
              key={voice}
              onPress={() => saveProviders({ ttsVoice: voice })}
              style={[styles.chip, providerConfig.ttsVoice === voice && styles.chipActive]}
            >
              <Text
                style={[
                  styles.chipText,
                  providerConfig.ttsVoice === voice && styles.chipTextActive,
                ]}
              >
                {voice}
              </Text>
            </Pressable>
          ))}
        </View>
        <ModelDropdown
          title="원어민 음성 (Gemini TTS)"
          selectedModel={ttsModel}
          options={ttsDropdownOptions}
          onSelect={(id) => {
            setTtsModel(id);
            saveProviders({ ttsProvider: 'gemini_tts', ttsModel: id });
          }}
          onRefreshFromAccount={() => handleRefreshModels('tts')}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>API 키 & ChatGPT 구독 연결 (기기 암호화 저장)</Text>

        <View style={styles.rowBetween}>
          <Text style={[styles.label, { flex: 1 }]}>
            1. ChatGPT 구독 토큰 가져오기 (방법 A · 추천)
          </Text>
          <Pressable
            style={styles.guideBtn}
            onPress={() => setTokenGuideOpen(true)}
          >
            <Ionicons name="help-circle-outline" size={15} color={COLORS.primary} />
            <Text style={styles.guideBtnText}>발급·연동 가이드</Text>
          </Pressable>
        </View>
        <Text style={styles.helper}>
          PC에서 1회 로그인해 발급받은 JSON 토큰을 붙여넣으면 Expo Go에서도 즉시 ChatGPT
          구독(GPT-6)을 사용할 수 있습니다. 처음이라면 위 '발급·연동 가이드'를 눌러보세요.
        </Text>
        {openaiOAuthConnected && (
          <Text
            style={[
              styles.helper,
              { color: chatGptPlanActive ? COLORS.accent : COLORS.warning, fontWeight: '700' },
            ]}
          >
            {chatGptPlanActive
              ? '✓ ChatGPT 구독 한도 연동 활성 (chatgpt.tokens.use.direct)'
              : '✓ ChatGPT OAuth 토큰 저장됨 (LLM 연결 테스트로 확인하세요)'}
          </Text>
        )}
        <TextInput
          style={[styles.input, { minHeight: 74, textAlignVertical: 'top' }]}
          value={chatGptTokenPaste}
          onChangeText={setChatGptTokenPaste}
          placeholder='{"accessToken":"...","refreshToken":"...","clientId":"oaiapp_..."}'
          placeholderTextColor={COLORS.textMuted}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View style={styles.oauthRow}>
          <Pressable
            style={[styles.secondaryBtn, !chatGptTokenPaste.trim() && styles.disabledBtn]}
            disabled={!chatGptTokenPaste.trim()}
            onPress={handleImportChatGptToken}
          >
            <Text style={styles.secondaryBtnText}>ChatGPT 구독 토큰 적용</Text>
          </Pressable>
          {openaiOAuthConnected && (
            <Pressable style={styles.dangerBtn} onPress={disconnectOpenAiOAuth}>
              <Text style={styles.dangerBtnText}>연결 해제</Text>
            </Pressable>
          )}
        </View>

        <View style={styles.divider} />

        <Text style={styles.label}>2. Gemini API Key (원어민 TTS 필수 · AI Studio 무료 티어)</Text>
        <TextInput
          style={styles.input}
          value={geminiApiKey}
          onChangeText={setGeminiApiKey}
          placeholder="AIza..."
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <Text style={styles.label}>3. Cloudflare Account ID (Workers AI 무료 이미지 필수)</Text>
        <TextInput
          style={styles.input}
          value={cloudflareAccountId}
          onChangeText={setCloudflareAccountId}
          placeholder="32자리 Cloudflare Account ID"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="none"
        />

        <Text style={styles.label}>Cloudflare Workers AI API Token (무료 이미지 필수)</Text>
        <TextInput
          style={styles.input}
          value={cloudflareApiToken}
          onChangeText={setCloudflareApiToken}
          placeholder="Workers AI Read/Run 권한 API Token"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <Text style={styles.label}>4. Freesound API Key (장면 카드 무료 환경음)</Text>
        <TextInput
          style={styles.input}
          value={freesoundApiKey}
          onChangeText={setFreesoundApiKey}
          placeholder="Freesound token"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <View style={styles.divider} />

        <Text style={styles.label}>선택 API 키 (OpenAI / Anthropic)</Text>
        <TextInput
          style={styles.input}
          value={openaiApiKey}
          onChangeText={setOpenaiApiKey}
          placeholder="OpenAI API Key (sk-...)"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />
        <TextInput
          style={styles.input}
          value={anthropicApiKey}
          onChangeText={setAnthropicApiKey}
          placeholder="Anthropic API Key (sk-ant-...)"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <View style={styles.divider} />

        <Text style={styles.label}>고급: 정식 등록된 OAuth Client ID 직접 연결 (개발 빌드용)</Text>
        <TextInput
          style={styles.input}
          value={openaiOAuthClientId}
          onChangeText={setOpenaiOAuthClientId}
          placeholder="OpenAI OAuth Client ID (oaiapp_...)"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="none"
        />
        <Text style={styles.helper}>OpenAI Redirect URI: {openaiRedirectUri}</Text>
        <View style={styles.oauthRow}>
          <Pressable
            style={[styles.secondaryBtn, !openaiOAuthClientId.trim() && styles.disabledBtn]}
            disabled={!openaiOAuthClientId.trim() || !openaiAuthRequest}
            onPress={() => promptOpenAiAsync()}
          >
            <Text style={styles.secondaryBtnText}>앱 내 Sign in with ChatGPT</Text>
          </Pressable>
        </View>

        <Text style={styles.label}>Google OAuth PKCE Client ID (Gemini API 무료/클라우드 과금)</Text>
        <Text style={styles.helper}>
          참고: Google OAuth는 Gemini 개인 구독이 아닌 Google Cloud/AI Studio API 한도를 사용합니다.
        </Text>
        <TextInput
          style={styles.input}
          value={oauthClientId}
          onChangeText={setOauthClientId}
          placeholder="xxxx.apps.googleusercontent.com"
          placeholderTextColor={COLORS.textMuted}
          autoCapitalize="none"
        />
        <Text style={styles.helper}>Redirect URI: {redirectUri}</Text>

        <View style={styles.oauthRow}>
          <Pressable
            style={[styles.secondaryBtn, !oauthClientId.trim() && styles.disabledBtn]}
            disabled={!oauthClientId.trim() || !authRequest}
            onPress={() => promptAsync()}
          >
            <Text style={styles.secondaryBtnText}>
              {oauthConnected ? 'Google OAuth 다시 연결' : 'Google OAuth 로그인'}
            </Text>
          </Pressable>
          {oauthConnected && (
            <Pressable style={styles.dangerBtn} onPress={disconnectOAuth}>
              <Text style={styles.dangerBtnText}>연결 해제</Text>
            </Pressable>
          )}
        </View>

        <Pressable style={styles.primaryBtn} onPress={handleSaveKeys}>
          <Text style={styles.primaryBtnText}>키 및 모델 설정 저장</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>실시간 연결 테스트</Text>
        <Text style={styles.helper}>
          각 어댑터가 현재 입력된 키·모델로 정상 응답하는지 바로 확인합니다.
        </Text>

        {(
          [
            { key: 'llm', label: '텍스트 LLM 테스트' },
            { key: 'image', label: '이미지 생성 테스트' },
            { key: 'tts', label: '원어민 TTS 테스트' },
            { key: 'sound', label: 'Freesound 검색 테스트' },
          ] as const
        ).map((item) => {
          const res = testResults[item.key];
          const busy = testing === item.key;
          return (
            <View key={item.key} style={styles.testBlock}>
              <Pressable
                style={styles.testBtn}
                onPress={() => runTest(item.key)}
                disabled={testing !== null}
              >
                {busy ? (
                  <ActivityIndicator size="small" color={COLORS.primary} />
                ) : (
                  <Text style={styles.testBtnText}>{item.label}</Text>
                )}
              </Pressable>
              {res && (
                <Text style={[styles.testResult, res.ok ? styles.okText : styles.errText]}>
                  {res.ok ? '성공' : '실패'} ({res.latencyMs}ms) — {res.detail}
                </Text>
              )}
            </View>
          );
        })}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>로컬 데이터 백업 / 복원</Text>
        <Text style={styles.helper}>
          학습 기록, 개인 경험, 어원 도감, FSRS 복습 상태를 기기 문서 폴더에 JSON으로 백업하고
          복원할 수 있습니다.
        </Text>
        <Pressable
          style={[styles.secondaryBtn, backupBusy && styles.disabledBtn]}
          disabled={backupBusy}
          onPress={async () => {
            setBackupBusy(true);
            try {
              const db = await getDb();
              const res = await exportBackupToLocalFile(db);
              setBackupFiles(listLocalBackupFiles());
              Alert.alert('백업 완료', `총 ${res.recordCount}건의 레코드가 저장되었습니다.`);
            } catch (err) {
              Alert.alert('백업 실패', err instanceof Error ? err.message : String(err));
            } finally {
              setBackupBusy(false);
            }
          }}
        >
          <Text style={styles.secondaryBtnText}>
            {backupBusy ? '처리 중...' : '현재 학습 데이터 JSON 백업'}
          </Text>
        </Pressable>

        {backupFiles.slice(0, 3).map((file) => (
          <Pressable
            key={file.uri}
            style={styles.testBtn}
            disabled={backupBusy}
            onPress={() => {
              Alert.alert(
                '백업 복원 확인',
                `${file.name} 시점으로 현재 데이터를 덮어쓸까요?`,
                [
                  { text: '취소', style: 'cancel' },
                  {
                    text: '복원',
                    style: 'destructive',
                    onPress: async () => {
                      setBackupBusy(true);
                      try {
                        const db = await getDb();
                        const count = await restoreBackupFromUri(db, file.uri);
                        await refreshAll();
                        Alert.alert('복원 완료', `${count}건의 레코드를 복원했습니다.`);
                      } catch (err) {
                        Alert.alert('복원 실패', err instanceof Error ? err.message : String(err));
                      } finally {
                        setBackupBusy(false);
                      }
                    },
                  },
                ],
              );
            }}
          >
            <Text style={styles.testBtnText}>복원: {file.name}</Text>
          </Pressable>
        ))}
      </View>

      <ChatGptTokenGuideModal
        visible={tokenGuideOpen}
        onClose={() => setTokenGuideOpen(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { padding: 16, gap: 14, paddingBottom: 44 },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADIUS.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 10,
  },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.textSecondary, marginTop: 4 },
  helper: { fontSize: 12, color: COLORS.textMuted, lineHeight: 18 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: RADIUS.pill,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  chipActive: { backgroundColor: COLORS.primarySoft, borderColor: COLORS.primary },
  chipText: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  chipTextActive: { color: COLORS.primary },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  inlineStepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.sm,
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  smallBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.text },
  inlineValue: { minWidth: 42, textAlign: 'center', fontSize: 15, fontWeight: '800', color: COLORS.primary },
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
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  oauthRow: { flexDirection: 'row', gap: 8 },
  secondaryBtn: {
    flex: 1,
    backgroundColor: COLORS.primarySoft,
    borderWidth: 1,
    borderColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  disabledBtn: { opacity: 0.45 },
  secondaryBtnText: { color: COLORS.primary, fontSize: 13, fontWeight: '700' },
  dangerBtn: {
    paddingHorizontal: 14,
    justifyContent: 'center',
    borderRadius: RADIUS.md,
    backgroundColor: COLORS.dangerSoft,
  },
  dangerBtnText: { color: COLORS.danger, fontSize: 13, fontWeight: '700' },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: RADIUS.md,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryBtnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  testBlock: { gap: 6 },
  testBtn: {
    backgroundColor: COLORS.surfaceMuted,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  testBtnText: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  testResult: { fontSize: 12, lineHeight: 18 },
  okText: { color: COLORS.accent },
  errText: { color: COLORS.danger },
  guideBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  guideBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
});
