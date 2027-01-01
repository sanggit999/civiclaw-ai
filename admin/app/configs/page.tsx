'use client';

import React, { useState, useEffect } from 'react';
import {
  VStack,
  HStack,
  Heading,
  Text,
  Card,
  Button,
  Badge,
  TextInput,
  Banner,
  StackItem,
} from '@astryxdesign/core';
import { fetchSystemConfigs, updateSystemConfig } from '@/lib/api-client';
import { PageContainer } from '@/components/PageContainer';
import { LoadErrorBanner } from '@/components/LoadErrorBanner';

const DEFAULT_CONFIG_FORM = {
  keywordWeight: '0.25',
  unigramWeight: '0.35',
  bigramWeight: '0.40',
  citationArticleBonus: '0.35',
  citationDocBonus: '0.15',
  confidenceThreshold: '0.65',
  minQueryLength: '3',
  llmMaxOutputTokens: '4096',
  assistantPronoun: 'Mình',
  userPronoun: 'Bạn',
  stopWords: [
    'là', 'và', 'hoặc', 'thì', 'mà', 'của', 'ở', 'tại', 'trong', 'khi',
    'bị', 'được', 'cho', 'về', 'này', 'đó', 'gì', 'bao', 'nhiêu', 'mấy',
    'các', 'những', 'một', 'cái', 'quy', 'định', 'theo',
  ],
};

function parseNonNegativeNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

export default function SystemConfigsPage() {
  const [keywordWeight, setKeywordWeight] = useState(DEFAULT_CONFIG_FORM.keywordWeight);
  const [unigramWeight, setUnigramWeight] = useState(DEFAULT_CONFIG_FORM.unigramWeight);
  const [bigramWeight, setBigramWeight] = useState(DEFAULT_CONFIG_FORM.bigramWeight);
  const [citationArticleBonus, setCitationArticleBonus] = useState(DEFAULT_CONFIG_FORM.citationArticleBonus);
  const [citationDocBonus, setCitationDocBonus] = useState(DEFAULT_CONFIG_FORM.citationDocBonus);
  const [confidenceThreshold, setConfidenceThreshold] = useState(DEFAULT_CONFIG_FORM.confidenceThreshold);
  const [minQueryLength, setMinQueryLength] = useState(DEFAULT_CONFIG_FORM.minQueryLength);
  const [llmMaxOutputTokens, setLlmMaxOutputTokens] = useState(DEFAULT_CONFIG_FORM.llmMaxOutputTokens);
  const [assistantPronoun, setAssistantPronoun] = useState(DEFAULT_CONFIG_FORM.assistantPronoun);
  const [userPronoun, setUserPronoun] = useState(DEFAULT_CONFIG_FORM.userPronoun);
  const [policyLaborJson, setPolicyLaborJson] = useState('');
  const [policyRentalJson, setPolicyRentalJson] = useState('');
  const [policyCivilJson, setPolicyCivilJson] = useState('');
  const [stopWords, setStopWords] = useState<string[]>(DEFAULT_CONFIG_FORM.stopWords);
  const [newStopWord, setNewStopWord] = useState('');
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [loadError, setLoadError] = useState(false);
  // Chỉ dựng form (và nút Lưu) sau khi đã đọc được DB, để giá trị mặc định không đè cấu hình thật
  const [loaded, setLoaded] = useState(false);
  const [noStoredConfig, setNoStoredConfig] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    async function loadConfigs() {
      let configs: Awaited<ReturnType<typeof fetchSystemConfigs>>;
      try {
        configs = await fetchSystemConfigs();
      } catch {
        // Không hiện form: giá trị mặc định trên form không được ghi đè cấu hình trong DB
        setLoadError(true);
        return;
      }
      // Giữ banner lỗi cho tới khi đọc được, tránh lộ form trong lúc thử lại
      setLoadError(false);
      setNoStoredConfig(configs.length === 0);

      const weightsCfg = configs.find((c) => c.key === 'search_weights');
      if (weightsCfg && typeof weightsCfg.value === 'object' && weightsCfg.value !== null) {
        const val = weightsCfg.value as Record<string, number>;
        if (val.keyword !== undefined) setKeywordWeight(String(val.keyword));
        if (val.unigram !== undefined) setUnigramWeight(String(val.unigram));
        if (val.bigram !== undefined) setBigramWeight(String(val.bigram));
        if (val.citationArticleBonus !== undefined) setCitationArticleBonus(String(val.citationArticleBonus));
        if (val.citationDocBonus !== undefined) setCitationDocBonus(String(val.citationDocBonus));
      }

      const confThresh = configs.find((c) => c.key === 'confidence_threshold');
      if (confThresh && typeof confThresh.value === 'number') {
        setConfidenceThreshold(String(confThresh.value));
      }

      const minLenCfg = configs.find((c) => c.key === 'min_query_length');
      if (minLenCfg && typeof minLenCfg.value === 'number') {
        setMinQueryLength(String(minLenCfg.value));
      }

      const maxTokensCfg = configs.find((c) => c.key === 'llm_max_output_tokens');
      if (maxTokensCfg && typeof maxTokensCfg.value === 'number') {
        setLlmMaxOutputTokens(String(maxTokensCfg.value));
      }

      const personaCfg = configs.find((c) => c.key === 'chat_persona');
      if (personaCfg && typeof personaCfg.value === 'object' && personaCfg.value !== null) {
        const p = personaCfg.value as Record<string, unknown>;
        if (typeof p.assistantPronoun === 'string' && p.assistantPronoun.trim()) {
          setAssistantPronoun(p.assistantPronoun.trim());
        }
        if (typeof p.userPronoun === 'string' && p.userPronoun.trim()) {
          setUserPronoun(p.userPronoun.trim());
        }
      }

      const laborCfg = configs.find((c) => c.key === 'contract_policy_labor');
      if (laborCfg && laborCfg.value) setPolicyLaborJson(JSON.stringify(laborCfg.value, null, 2));
      const rentalCfg = configs.find((c) => c.key === 'contract_policy_rental');
      if (rentalCfg && rentalCfg.value) setPolicyRentalJson(JSON.stringify(rentalCfg.value, null, 2));
      const civilCfg = configs.find((c) => c.key === 'contract_policy_civil');
      if (civilCfg && civilCfg.value) setPolicyCivilJson(JSON.stringify(civilCfg.value, null, 2));
      setLoaded(true);

      const stopWordsCfg = configs.find(
        (c) => c.key === 'stop_words' || c.key === 'stop_words_vietnamese'
      );
      if (stopWordsCfg && Array.isArray(stopWordsCfg.value)) {
        const cleaned = stopWordsCfg.value
          .map((item) => String(item).trim())
          .filter((item) => item.length > 0);
        if (cleaned.length > 0) {
          setStopWords(cleaned);
        }
      }
    }
    loadConfigs();
  }, [reloadKey]);

  const handleAddStopWord = () => {
    const clean = newStopWord.trim().toLowerCase();
    if (!clean || stopWords.includes(clean)) return;
    setStopWords((prev) => [...prev, clean]);
    setNewStopWord('');
  };

  const handleRemoveStopWord = (word: string) => {
    setStopWords((prev) => prev.filter((w) => w !== word));
  };

  const handleSave = async () => {
    setSavedMessage(null);
    setErrorMessage(null);

    const kw = parseNonNegativeNumber(keywordWeight);
    const uni = parseNonNegativeNumber(unigramWeight);
    const bi = parseNonNegativeNumber(bigramWeight);
    const art = parseNonNegativeNumber(citationArticleBonus);
    const doc = parseNonNegativeNumber(citationDocBonus);
    const thresh = parseNonNegativeNumber(confidenceThreshold);
    const minLen = Number(minQueryLength.trim());
    const maxTokens = Number(llmMaxOutputTokens.trim());

    if (kw === null || uni === null || bi === null || art === null || doc === null) {
      setErrorMessage('Các trọng số tìm kiếm phải là số không âm hợp lệ (chấp nhận >= 0).');
      return;
    }
    if (thresh === null || thresh <= 0 || thresh > 1) {
      setErrorMessage('Ngưỡng tự tin (`confidence_threshold`) phải nằm trong khoảng (0, 1].');
      return;
    }
    if (!Number.isInteger(minLen) || minLen < 1 || minLen > 50) {
      setErrorMessage('Độ dài tối thiểu (`min_query_length`) phải là số nguyên từ 1 đến 50.');
      return;
    }
    if (!Number.isInteger(maxTokens) || maxTokens < 256 || maxTokens > 32768) {
      setErrorMessage('Giới hạn token đầu ra (`llm_max_output_tokens`) phải là số nguyên từ 256 đến 32768.');
      return;
    }
    if (stopWords.length === 0) {
      setErrorMessage('Danh sách từ dừng (`stop_words`) không được để trống.');
      return;
    }

    const cleanAsst = assistantPronoun.trim();
    const cleanUser = userPronoun.trim();
    if (!cleanAsst || !cleanUser || cleanAsst.length > 20 || cleanUser.length > 20) {
      setErrorMessage('Xưng hô (`chat_persona`) phải là chuỗi không rỗng, tối đa 20 ký tự.');
      return;
    }

    const entries: Array<{
      key: string;
      value: Record<string, unknown> | number | string | boolean | string[] | unknown[];
    }> = [
      {
        key: 'search_weights',
        value: {
          keyword: kw,
          unigram: uni,
          bigram: bi,
          citationArticleBonus: art,
          citationDocBonus: doc,
        },
      },
      { key: 'confidence_threshold', value: thresh },
      { key: 'min_query_length', value: minLen },
      { key: 'llm_max_output_tokens', value: maxTokens },
      { key: 'stop_words', value: stopWords },
      { key: 'chat_persona', value: { assistantPronoun: cleanAsst, userPronoun: cleanUser } },
    ];

    for (const [key, rawJson] of [
      ['contract_policy_labor', policyLaborJson],
      ['contract_policy_rental', policyRentalJson],
      ['contract_policy_civil', policyCivilJson],
    ] as const) {
      if (rawJson.trim()) {
        try {
          const parsed = JSON.parse(rawJson);
          entries.push({ key, value: parsed });
        } catch {
          setErrorMessage(`JSON của ${key} không hợp lệ.`);
          return;
        }
      }
    }

    setSaving(true);
    try {
      const headResults = await Promise.all(
        entries.slice(0, -1).map((e) => updateSystemConfig(e.key, e.value, { skipReload: true }))
      );
      const lastEntry = entries[entries.length - 1];
      const lastResult = await updateSystemConfig(lastEntry.key, lastEntry.value, {
        skipReload: false,
      });
      const results = [...headResults, lastResult];

      const failed = results.find((r) => !r.success);
      if (failed) {
        setErrorMessage(failed.errorMessage || `Lưu khóa "${failed.key}" thất bại.`);
        return;
      }

      const reloaded = results.some((r) => r.gatewayReloaded);
      setSavedMessage(
        reloaded
          ? 'Cấu hình động đã được lưu lên Supabase và hot-reload trực tiếp vào Central API Gateway!'
          : 'Cấu hình động đã được lưu lên Supabase (Gateway sẽ nạp lại tự động khi trực tuyến).'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setKeywordWeight(DEFAULT_CONFIG_FORM.keywordWeight);
    setUnigramWeight(DEFAULT_CONFIG_FORM.unigramWeight);
    setBigramWeight(DEFAULT_CONFIG_FORM.bigramWeight);
    setCitationArticleBonus(DEFAULT_CONFIG_FORM.citationArticleBonus);
    setCitationDocBonus(DEFAULT_CONFIG_FORM.citationDocBonus);
    setConfidenceThreshold(DEFAULT_CONFIG_FORM.confidenceThreshold);
    setMinQueryLength(DEFAULT_CONFIG_FORM.minQueryLength);
    setLlmMaxOutputTokens(DEFAULT_CONFIG_FORM.llmMaxOutputTokens);
    setAssistantPronoun(DEFAULT_CONFIG_FORM.assistantPronoun);
    setUserPronoun(DEFAULT_CONFIG_FORM.userPronoun);
    setStopWords(DEFAULT_CONFIG_FORM.stopWords);
    setSavedMessage(null);
    setErrorMessage(null);
  };

  return (
    <PageContainer
      title="Cấu Hình Động Hệ Thống (System Configs)"
      description="Quản trị đồng bộ các tham số thuật toán tìm kiếm Auto-IDF (`search_weights`), ngưỡng tin cậy, độ dài tối thiểu và bộ từ dừng từ Supabase `system_configs`."
    >
      {loadError ? (
        <LoadErrorBanner message="Không tải được cấu hình hệ thống." onRetry={() => setReloadKey((k) => k + 1)} />
      ) : !loaded ? (
        <Text type="supporting">Đang tải cấu hình...</Text>
      ) : (
        <>
      {noStoredConfig && (
        <Banner
          status="info"
          title="Chưa có dữ liệu cấu hình"
          description="Database chưa lưu cấu hình nào. Form đang hiện giá trị mặc định của hệ thống."
        />
      )}

      {errorMessage && (
        <Banner
          status="warning"
          title="Không Thể Lưu Cấu Hình"
          description={errorMessage}
          isDismissable
          onDismiss={() => setErrorMessage(null)}
        />
      )}

      {savedMessage && (
        <Banner
          status="success"
          title="Đã Lưu Thành Công"
          description={savedMessage}
          isDismissable
          onDismiss={() => setSavedMessage(null)}
        />
      )}

      {/* Card 1: Trọng số Tìm kiếm Luật (search_weights - Spec 014) */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={4}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                1. Trọng Số Thuật Toán Tìm Kiếm (`search_weights`)
              </Heading>
            </StackItem>
            <Badge label="Auto-IDF + Bigram + Citation" variant="teal" />
          </HStack>
          <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
            Đồng bộ trực tiếp với bảng `system_configs` và `LegalSearchEngine.updateConfig()` qua API hot-reload.
          </Text>

          <HStack gap={3} wrap="wrap">
            <StackItem size="fill">
              <TextInput
                label="Keyword Weight (`keyword`)"
                description="Trọng số từ khóa chuyên ngành (mặc định 0.25)"
                value={keywordWeight}
                onChange={setKeywordWeight}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Unigram Auto-IDF Weight (`unigram`)"
                description="Trọng số độ bao phủ từ đơn IDF (mặc định 0.35)"
                value={unigramWeight}
                onChange={setUnigramWeight}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Bigram Phrase Weight (`bigram`)"
                description="Trọng số cụm 2 từ ghép tiếng Việt (mặc định 0.40)"
                value={bigramWeight}
                onChange={setBigramWeight}
              />
            </StackItem>
          </HStack>

          <HStack gap={3} wrap="wrap">
            <StackItem size="fill">
              <TextInput
                label="Citation Article Bonus (`citationArticleBonus`)"
                description="Điểm thưởng khi tra cứu đích danh Điều luật (mặc định 0.35)"
                value={citationArticleBonus}
                onChange={setCitationArticleBonus}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Citation Doc Bonus (`citationDocBonus`)"
                description="Điểm thưởng khi tra cứu đúng số hiệu văn bản (mặc định 0.15)"
                value={citationDocBonus}
                onChange={setCitationDocBonus}
              />
            </StackItem>
          </HStack>
        </VStack>
      </Card>

      {/* Card 2: Ngưỡng tự tin & Độ dài tối thiểu */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={4}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                2. Ngưỡng Tự Tin & Giới Hạn Đầu Vào (`confidence_threshold` & `min_query_length`)
              </Heading>
            </StackItem>
            <Badge label="Chống Bịa Đặt" variant="blue" />
          </HStack>
          <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
            Nếu độ khớp cao nhất thấp hơn ngưỡng tin cậy hoặc câu hỏi ngắn hơn độ dài tối thiểu, hệ thống kích hoạt Fallback Guard an toàn.
          </Text>

          <HStack gap={4} wrap="wrap">
            <StackItem size="fill">
              <TextInput
                label="Ngưỡng tự tin tối thiểu (`confidence_threshold`)"
                description="Khuyến nghị: 0.65 (trong khoảng 0.50 -> 0.95)"
                value={confidenceThreshold}
                onChange={setConfidenceThreshold}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Độ dài truy vấn tối thiểu (`min_query_length`)"
                description="Số ký tự tối thiểu để chạy tìm kiếm (mặc định: 3)"
                value={minQueryLength}
                onChange={setMinQueryLength}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Giới hạn Token đầu ra LLM (`llm_max_output_tokens`)"
                description="Số token tối đa Gemini trả về mỗi lượt (256–32768, mặc định: 4096)"
                value={llmMaxOutputTokens}
                onChange={setLlmMaxOutputTokens}
              />
            </StackItem>
          </HStack>
        </VStack>
      </Card>

      {/* Card 3: Bộ từ dừng Stop Words tiếng Việt động */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                3. Bộ Lọc Từ Dừng Tiếng Việt (`stop_words`)
              </Heading>
            </StackItem>
            <Badge label={`${stopWords.length} từ đang nạp từ DB`} variant="teal" />
          </HStack>
          <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
            Danh sách hư từ động được nạp trực tiếp từ bảng `system_configs`. Nhấn nút xóa trên từng từ hoặc thêm từ mới bên dưới.
          </Text>
          <HStack gap={2} wrap="wrap">
            {stopWords.map((w) => (
              <Button
                key={w}
                label={`${w} ×`}
                variant="ghost"
                size="sm"
                onClick={() => handleRemoveStopWord(w)}
              />
            ))}
          </HStack>
          <HStack gap={2} vAlign="end" wrap="wrap">
            <StackItem size="fill">
              <TextInput
                label="Thêm từ dừng mới"
                description="Nhập 1 hư từ tiếng Việt (ví dụ: rằng, vậy...)"
                value={newStopWord}
                onChange={setNewStopWord}
              />
            </StackItem>
            <Button label="Thêm từ dừng" variant="secondary" size="md" onClick={handleAddStopWord} />
          </HStack>
        </VStack>
      </Card>

      {/* Card 4: Xưng hô mặc định (chat_persona) */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                4. Xưng Hô Mặc Định Chatbot (`chat_persona`)
              </Heading>
            </StackItem>
            <Badge label="Persona" variant="blue" />
          </HStack>
          <HStack gap={4} wrap="wrap">
            <StackItem size="fill">
              <TextInput
                label="Đại từ trợ lý (`assistantPronoun`)"
                description="Mặc định: Mình"
                value={assistantPronoun}
                onChange={setAssistantPronoun}
              />
            </StackItem>
            <StackItem size="fill">
              <TextInput
                label="Đại từ người dùng (`userPronoun`)"
                description="Mặc định: Bạn"
                value={userPronoun}
                onChange={setUserPronoun}
              />
            </StackItem>
          </HStack>
        </VStack>
      </Card>

      {/* Card 5: Chính sách Kiểm toán Hợp đồng (contract_policy_*) */}
      <Card
        padding={4}
        style={{
          backgroundColor: '#131B2E',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: '10px',
        }}
      >
        <VStack gap={3}>
          <HStack gap={2} vAlign="center">
            <StackItem size="fill">
              <Heading level={3} style={{ fontSize: '16px', fontWeight: 600, color: '#F8FAFC', margin: 0 }}>
                5. Chính Sách Kiểm Toán Hợp Đồng (`contract_policy_*` JSON)
              </Heading>
            </StackItem>
            <Badge label="Contract Auditor" variant="teal" />
          </HStack>
          <Text type="supporting" style={{ fontSize: '13px', color: '#94A3B8' }}>
            Chỉnh sửa JSON chính sách (bỏ trống nếu giữ nguyên hoặc chưa seed).
          </Text>
          {[
            ['contract_policy_labor', policyLaborJson, setPolicyLaborJson],
            ['contract_policy_rental', policyRentalJson, setPolicyRentalJson],
            ['contract_policy_civil', policyCivilJson, setPolicyCivilJson],
          ].map(([label, val, setter]) => (
            <VStack key={label as string} gap={1}>
              <Text type="supporting" style={{ fontSize: '12px', color: '#CBD5E1', fontWeight: 600 }}>
                {label as string}
              </Text>
              <textarea
                value={val as string}
                onChange={(e) => (setter as (v: string) => void)(e.target.value)}
                rows={4}
                placeholder={`{ "title": "...", "limits": [] }`}
                style={{
                  width: '100%',
                  backgroundColor: '#0B1120',
                  color: '#E2E8F0',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '6px',
                  padding: '8px',
                  fontFamily: 'monospace',
                  fontSize: '12px',
                }}
              />
            </VStack>
          ))}
        </VStack>
      </Card>

      {/* Nút hành động */}
      <HStack gap={3} hAlign="end">
        <Button label="Khôi phục mặc định" variant="secondary" onClick={handleReset} />
        <Button
          label={saving ? 'Đang lưu & Hot-reload...' : 'Lưu thay đổi cấu hình'}
          variant="primary"
          onClick={handleSave}
        />
      </HStack>
        </>
      )}
    </PageContainer>
  );
}
