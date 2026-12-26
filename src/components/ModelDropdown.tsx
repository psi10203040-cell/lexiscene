import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { ModelOption } from '@/providers/modelCatalog';
import { COLORS, RADIUS } from '@/theme/tokens';

interface Props {
  title: string;
  selectedModel: string;
  options: ModelOption[];
  onSelect: (modelId: string) => void;
  onRefreshFromAccount?: () => Promise<void>;
}

export function ModelDropdown({
  title,
  selectedModel,
  options,
  onSelect,
  onRefreshFromAccount,
}: Props) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [customId, setCustomId] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const selectedOption = useMemo(
    () => options.find((o) => o.id === selectedModel),
    [options, selectedModel],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        o.label.toLowerCase().includes(q) ||
        (o.description ?? '').toLowerCase().includes(q),
    );
  }, [options, search]);

  const handleRefresh = async () => {
    if (!onRefreshFromAccount || refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    try {
      await onRefreshFromAccount();
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  };

  const handleApplyCustom = () => {
    const trimmed = customId.trim();
    if (!trimmed) return;
    onSelect(trimmed);
    setCustomId('');
    setOpen(false);
  };

  return (
    <>
      <Pressable style={styles.trigger} onPress={() => setOpen(true)}>
        <View style={{ flex: 1 }}>
          <View style={styles.triggerTop}>
            <Text style={styles.triggerLabel} numberOfLines={1}>
              {selectedOption?.label ?? selectedModel}
            </Text>
            {selectedOption?.badge ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{selectedOption.badge}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.triggerId} numberOfLines={1}>
            {selectedModel}
          </Text>
        </View>
        <Ionicons name="chevron-down" size={18} color={COLORS.textSecondary} />
      </Pressable>

      <Modal
        visible={open}
        transparent
        animationType="slide"
        onRequestClose={() => setOpen(false)}
      >
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>{title} 모델 선택</Text>
              <Pressable onPress={() => setOpen(false)} style={{ padding: 4 }}>
                <Ionicons name="close" size={22} color={COLORS.text} />
              </Pressable>
            </View>

            <View style={styles.toolbar}>
              <TextInput
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
                placeholder="모델 이름 또는 ID 검색..."
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="none"
              />
              {onRefreshFromAccount && (
                <Pressable
                  style={styles.refreshBtn}
                  onPress={handleRefresh}
                  disabled={refreshing}
                >
                  {refreshing ? (
                    <ActivityIndicator size="small" color={COLORS.primary} />
                  ) : (
                    <>
                      <Ionicons name="cloud-download-outline" size={15} color={COLORS.primary} />
                      <Text style={styles.refreshText}>내 계정 동기화</Text>
                    </>
                  )}
                </Pressable>
              )}
            </View>

            {refreshError ? <Text style={styles.errorText}>{refreshError}</Text> : null}

            <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
              {filtered.map((opt) => {
                const isSelected = opt.id === selectedModel;
                return (
                  <Pressable
                    key={opt.id}
                    style={[styles.optionRow, isSelected && styles.optionRowSelected]}
                    onPress={() => {
                      onSelect(opt.id);
                      setOpen(false);
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={styles.triggerTop}>
                        <Text
                          style={[
                            styles.optionLabel,
                            isSelected && { color: COLORS.primary },
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {opt.badge ? (
                          <View
                            style={[
                              styles.badge,
                              opt.source === 'account' && styles.accountBadge,
                            ]}
                          >
                            <Text
                              style={[
                                styles.badgeText,
                                opt.source === 'account' && styles.accountBadgeText,
                              ]}
                            >
                              {opt.badge}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.optionId}>{opt.id}</Text>
                      {opt.description ? (
                        <Text style={styles.optionDesc}>{opt.description}</Text>
                      ) : null}
                    </View>
                    {isSelected && (
                      <Ionicons name="checkmark-circle" size={20} color={COLORS.primary} />
                    )}
                  </Pressable>
                );
              })}

              <View style={styles.customBox}>
                <Text style={styles.customLabel}>목록에 없는 신규 모델 ID 직접 입력</Text>
                <View style={styles.customRow}>
                  <TextInput
                    style={[styles.searchInput, { flex: 1 }]}
                    value={customId}
                    onChangeText={setCustomId}
                    placeholder="예: gpt-6.3-astra"
                    placeholderTextColor={COLORS.textMuted}
                    autoCapitalize="none"
                  />
                  <Pressable style={styles.applyBtn} onPress={handleApplyCustom}>
                    <Text style={styles.applyBtnText}>적용</Text>
                  </Pressable>
                </View>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  triggerTop: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  triggerLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  triggerId: { fontSize: 12, color: COLORS.textMuted, marginTop: 2 },
  badge: {
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: RADIUS.pill,
  },
  badgeText: { fontSize: 10, fontWeight: '700', color: COLORS.primary },
  accountBadge: { backgroundColor: COLORS.accentSoft },
  accountBadgeText: { color: COLORS.accent },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: RADIUS.lg,
    borderTopRightRadius: RADIUS.lg,
    maxHeight: '82%',
    padding: 16,
    gap: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: COLORS.text },
  toolbar: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  searchInput: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADIUS.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: COLORS.text,
  },
  refreshBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.primarySoft,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
  },
  refreshText: { fontSize: 12, fontWeight: '700', color: COLORS.primary },
  errorText: { fontSize: 12, color: COLORS.danger },
  list: { maxHeight: 420 },
  listContent: { gap: 8, paddingBottom: 20 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: RADIUS.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
  },
  optionRowSelected: {
    borderColor: COLORS.primary,
    backgroundColor: COLORS.primarySoft,
  },
  optionLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  optionId: { fontSize: 11, color: COLORS.textMuted },
  optionDesc: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  customBox: {
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 8,
  },
  customLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  customRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  applyBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: RADIUS.md,
  },
  applyBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
});
