import { SupabaseClient } from '@supabase/supabase-js';
import {
  IUserProfileStore,
  UpdateUserProfileInput,
  UserChannel,
  UserMemoryNote,
  UserProfile,
  UserProfileConfig,
} from './types.js';
import {
  normalizeExternalUserId,
  normalizeUserChannel,
  resolveUserProfileConfig,
  sanitizeAndAppendNote,
  sanitizeAndMergeFacts,
} from './in-memory-user-profile-store.js';

interface SupabaseUserProfileRow {
  id: string;
  channel: string;
  external_user_id: string;
  display_name: string | null;
  preferred_domain: string | null;
  profile_facts: Record<string, string> | null;
  memory_notes: UserMemoryNote[] | null;
  last_session_id: string | null;
  created_at: string;
  updated_at: string;
}

function toUserProfile(row: SupabaseUserProfileRow): UserProfile {
  return {
    id: row.id,
    channel: row.channel as UserChannel,
    externalUserId: row.external_user_id,
    displayName: row.display_name ?? undefined,
    preferredDomain: row.preferred_domain ?? undefined,
    profileFacts:
      row.profile_facts && typeof row.profile_facts === 'object' ? row.profile_facts : {},
    memoryNotes: Array.isArray(row.memory_notes) ? row.memory_notes : [],
    lastSessionId: row.last_session_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Bộ lưu trữ hồ sơ người dùng trên Supabase PostgreSQL (public.user_profiles).
 * Yêu cầu service_role client vì bảng bật RLS nghiêm ngặt.
 */
export class SupabaseUserProfileStore implements IUserProfileStore {
  private config: Required<UserProfileConfig>;

  constructor(
    private client: SupabaseClient,
    config?: UserProfileConfig
  ) {
    this.config = resolveUserProfileConfig(config);
  }

  async getProfile(
    externalUserId: string,
    channel?: UserChannel
  ): Promise<UserProfile | null> {
    const normalizedId = normalizeExternalUserId(externalUserId, this.config);
    const normalizedChannel = normalizeUserChannel(channel, this.config);

    const { data, error } = await this.client
      .from('user_profiles')
      .select('*')
      .eq('channel', normalizedChannel)
      .eq('external_user_id', normalizedId)
      .maybeSingle();

    if (error) {
      throw new Error(`Lỗi truy vấn user_profiles: ${error.message}`);
    }
    if (!data) return null;
    return toUserProfile(data as SupabaseUserProfileRow);
  }

  async upsertProfile(input: UpdateUserProfileInput): Promise<UserProfile> {
    const normalizedId = normalizeExternalUserId(input.externalUserId, this.config);
    const normalizedChannel = normalizeUserChannel(input.channel, this.config);
    const existing = await this.getProfile(normalizedId, normalizedChannel);
    const now = new Date().toISOString();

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

    const payload = {
      channel: normalizedChannel,
      external_user_id: normalizedId,
      display_name:
        input.displayName !== undefined ? input.displayName : existing?.displayName ?? null,
      preferred_domain:
        input.preferredDomain !== undefined
          ? input.preferredDomain
          : existing?.preferredDomain ?? null,
      profile_facts: nextFacts,
      memory_notes: nextNotes,
      last_session_id:
        input.lastSessionId !== undefined
          ? input.lastSessionId
          : existing?.lastSessionId ?? null,
      updated_at: now,
    };

    const { data, error } = await this.client
      .from('user_profiles')
      .upsert(payload, { onConflict: 'channel,external_user_id' })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`Lỗi cập nhật user_profiles: ${error?.message || 'Không có dữ liệu'}`);
    }
    return toUserProfile(data as SupabaseUserProfileRow);
  }

  async deleteProfile(
    externalUserId: string,
    channel?: UserChannel
  ): Promise<boolean> {
    const normalizedId = normalizeExternalUserId(externalUserId, this.config);
    const normalizedChannel = normalizeUserChannel(channel, this.config);

    const { error } = await this.client
      .from('user_profiles')
      .delete()
      .eq('channel', normalizedChannel)
      .eq('external_user_id', normalizedId);

    return !error;
  }
}
