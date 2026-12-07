import {
  DEFAULT_USER_PROFILE_CONFIG,
  IUserProfileStore,
  UpdateUserProfileInput,
  UserChannel,
  UserMemoryNote,
  UserProfile,
  UserProfileConfig,
} from './types.js';

const CONTROL_CHAR_REGEX = /[\u0000-\u001F\u007F]/;
const VALID_CHANNELS = new Set<UserChannel>(['telegram', 'web', 'api']);

export function resolveUserProfileConfig(
  config?: UserProfileConfig
): Required<UserProfileConfig> {
  return {
    ...DEFAULT_USER_PROFILE_CONFIG,
    ...config,
  };
}

/**
 * Chuẩn hóa và kiểm tra hợp lệ externalUserId (telegramId) tại trust boundary.
 */
export function normalizeExternalUserId(
  raw: unknown,
  config?: UserProfileConfig
): string {
  const cfg = resolveUserProfileConfig(config);
  if (typeof raw !== 'string') {
    throw new Error('telegramId phải là chuỗi không rỗng.');
  }

  const trimmed = raw.trim().replace(/^(?:telegram:|tg:)/i, '').trim();
  if (!trimmed) {
    throw new Error('telegramId không được để trống.');
  }
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new Error('telegramId chứa ký tự điều khiển không hợp lệ.');
  }
  if (trimmed.length > cfg.maxExternalUserIdLength) {
    throw new Error(
      `telegramId vượt quá độ dài tối đa (${cfg.maxExternalUserIdLength} ký tự).`
    );
  }
  return trimmed;
}

export function normalizeUserChannel(
  raw: unknown,
  config?: UserProfileConfig
): UserChannel {
  const cfg = resolveUserProfileConfig(config);
  if (raw === undefined || raw === null || raw === '') {
    return cfg.defaultChannel;
  }
  if (typeof raw !== 'string' || !VALID_CHANNELS.has(raw as UserChannel)) {
    throw new Error('channel không hợp lệ. Chỉ hỗ trợ: telegram, web, api.');
  }
  return raw as UserChannel;
}

/**
 * Gộp và kiểm tra giới hạn profileFacts theo UserProfileConfig.
 */
export function sanitizeAndMergeFacts(
  existing: Record<string, string>,
  incoming: unknown,
  options: { replaceFacts?: boolean; clearFacts?: boolean },
  config?: UserProfileConfig
): Record<string, string> {
  const cfg = resolveUserProfileConfig(config);
  if (options.clearFacts) {
    return {};
  }

  const base: Record<string, string> = options.replaceFacts ? {} : { ...existing };
  if (incoming === undefined) {
    return base;
  }
  if (typeof incoming !== 'object' || incoming === null || Array.isArray(incoming)) {
    throw new Error('profileFacts phải là một object key-value hợp lệ.');
  }

  for (const [rawKey, rawVal] of Object.entries(incoming as Record<string, unknown>)) {
    const key = rawKey.trim();
    if (!key) continue;
    if (CONTROL_CHAR_REGEX.test(key) || key.length > cfg.maxFactKeyLength) {
      throw new Error(
        `Khóa profileFacts "${key.slice(0, 20)}" không hợp lệ hoặc vượt quá ${cfg.maxFactKeyLength} ký tự.`
      );
    }

    const val = typeof rawVal === 'string' ? rawVal.trim() : String(rawVal ?? '').trim();
    if (CONTROL_CHAR_REGEX.test(val)) {
      throw new Error(`Giá trị profileFacts cho "${key}" chứa ký tự điều khiển không hợp lệ.`);
    }
    if (val.length > cfg.maxFactValueLength) {
      throw new Error(
        `Giá trị profileFacts cho "${key}" vượt quá ${cfg.maxFactValueLength} ký tự.`
      );
    }
    if (val) {
      base[key] = val;
    }
  }

  if (Object.keys(base).length > cfg.maxFactsPerUser) {
    throw new Error(
      `Số lượng profileFacts vượt quá giới hạn tối đa (${cfg.maxFactsPerUser}).`
    );
  }
  return base;
}

/**
 * Kiểm tra và nối ghi chú mới, tự cắt giữ tối đa maxNotesPerUser ghi chú gần nhất.
 */
export function sanitizeAndAppendNote(
  existing: UserMemoryNote[],
  rawNote: unknown,
  config?: UserProfileConfig,
  now = new Date().toISOString()
): UserMemoryNote[] {
  const cfg = resolveUserProfileConfig(config);
  if (rawNote === undefined || rawNote === null) {
    return [...existing];
  }
  if (typeof rawNote !== 'string') {
    throw new Error('note phải là chuỗi văn bản.');
  }

  const trimmed = rawNote.trim();
  if (!trimmed) {
    return [...existing];
  }
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new Error('note chứa ký tự điều khiển không hợp lệ.');
  }
  if (trimmed.length > cfg.maxNoteLength) {
    throw new Error(`note vượt quá độ dài tối đa (${cfg.maxNoteLength} ký tự).`);
  }

  const next = [...existing, { text: trimmed, createdAt: now }];
  return next.length > cfg.maxNotesPerUser
    ? next.slice(next.length - cfg.maxNotesPerUser)
    : next;
}

function generateProfileId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Bộ lưu trữ hồ sơ người dùng trong bộ nhớ RAM (phục vụ kiểm thử offline & fallback).
 */
export class InMemoryUserProfileStore implements IUserProfileStore {
  private profiles = new Map<string, UserProfile>();
  private config: Required<UserProfileConfig>;

  constructor(config?: UserProfileConfig) {
    this.config = resolveUserProfileConfig(config);
  }

  private buildKey(externalUserId: string, channel?: UserChannel): string {
    const normalizedId = normalizeExternalUserId(externalUserId, this.config);
    const normalizedChannel = normalizeUserChannel(channel, this.config);
    return `${normalizedChannel}:${normalizedId}`;
  }

  async getProfile(
    externalUserId: string,
    channel?: UserChannel
  ): Promise<UserProfile | null> {
    const key = this.buildKey(externalUserId, channel);
    const found = this.profiles.get(key);
    if (!found) return null;
    return {
      ...found,
      profileFacts: { ...found.profileFacts },
      memoryNotes: found.memoryNotes.map((n) => ({ ...n })),
    };
  }

  async upsertProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
    const normalizedId = normalizeExternalUserId(input.externalUserId, this.config);
    const normalizedChannel = normalizeUserChannel(input.channel, this.config);
    const key = `${normalizedChannel}:${normalizedId}`;
    const now = new Date().toISOString();
    const existing = this.profiles.get(key);

    const nextFacts = sanitizeAndMergeFacts(
      existing?.profileFacts ?? {},
      input.profileFacts,
      { replaceFacts: input.replaceFacts, clearFacts: input.clearFacts },
      this.config
    );
    const nextNotes = sanitizeAndAppendNote(
      existing?.memoryNotes ?? [],
      input.note,
      this.config,
      now
    );

    const nextProfile: UserProfile = {
      id: existing?.id ?? generateProfileId(),
      channel: normalizedChannel,
      externalUserId: normalizedId,
      displayName: input.displayName !== undefined ? input.displayName : existing?.displayName,
      preferredDomain:
        input.preferredDomain !== undefined ? input.preferredDomain : existing?.preferredDomain,
      profileFacts: nextFacts,
      memoryNotes: nextNotes,
      lastSessionId:
        input.lastSessionId !== undefined ? input.lastSessionId : existing?.lastSessionId,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    this.profiles.set(key, nextProfile);
    return {
      ...nextProfile,
      profileFacts: { ...nextProfile.profileFacts },
      memoryNotes: nextProfile.memoryNotes.map((n) => ({ ...n })),
    };
  }

  async deleteProfile(
    externalUserId: string,
    channel?: UserChannel
  ): Promise<boolean> {
    const key = this.buildKey(externalUserId, channel);
    return this.profiles.delete(key);
  }
}
