import { describe, it, expect } from 'vitest';
import { LegalSearchEngine } from '../../../src/search/engine.js';
import { DefaultContractPolicyProvider } from '../../../src/contract/policy-provider.js';
import { InMemorySessionStore } from '../../../src/session/in-memory-session-store.js';
import { InMemoryUserProfileStore } from '../../../src/session/in-memory-user-profile-store.js';
import { SupabaseUserProfileStore } from '../../../src/session/supabase-user-profile-store.js';
import { SupabaseSessionStore } from '../../../src/session/supabase-session-store.js';
import { IUserProfileStore, UserProfileConfig } from '../../../src/session/types.js';
import { CivicLawMcpHandler } from '../../../src/mcp/civiclaw-mcp-handler.js';
import { LegalChunk } from '../../../src/ingestion/types.js';

function createTestHandler(
  userProfileStore: IUserProfileStore = new InMemoryUserProfileStore(),
  userProfileConfig?: UserProfileConfig
) {
  const searchEngine = new LegalSearchEngine([]);
  const policyProvider = new DefaultContractPolicyProvider();
  const sessionStore = new InMemorySessionStore();
  return new CivicLawMcpHandler({
    searchEngine,
    policyProvider,
    sessionStore,
    userProfileStore,
    userProfileConfig,
  });
}

describe('Spec 029: Per-User Telegram Memory', () => {
  describe('Slice 1: Happy Path', () => {
    it('registers 7 MCP tools including get_user_profile and update_user_profile', async () => {
      const handler = createTestHandler();
      const listRes = await handler.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      });

      const tools = (listRes?.result as { tools: Array<{ name: string }> })?.tools ?? [];
      expect(tools).toHaveLength(7);
      expect(tools.map((t) => t.name)).toContain('get_user_profile');
      expect(tools.map((t) => t.name)).toContain('update_user_profile');
    });

    it('updates and retrieves user profile strictly by telegramId with 0 LLM calls', async () => {
      const handler = createTestHandler();

      const emptyRes = await handler.callTool('get_user_profile', { telegramId: '884422' });
      expect(emptyRes.isError).toBeUndefined();
      expect((emptyRes.structuredContent as any).found).toBe(false);

      const updateRes = await handler.callTool('update_user_profile', {
        telegramId: '884422',
        displayName: 'Công dân Minh',
        preferredDomain: 'LABOR',
        profileFacts: { employment_type: 'hợp đồng xác định thời hạn' },
        note: 'Đang hỏi về trợ cấp thôi việc',
      });
      expect(updateRes.isError).toBeUndefined();
      expect((updateRes.structuredContent as any).updated).toBe(true);

      const getRes = await handler.callTool('get_user_profile', { telegramId: '884422' });
      expect(getRes.isError).toBeUndefined();
      const data = getRes.structuredContent as any;
      expect(data.found).toBe(true);
      expect(data.profile.externalUserId).toBe('884422');
      expect(data.profile.channel).toBe('telegram');
      expect(data.profile.displayName).toBe('Công dân Minh');
      expect(data.profile.preferredDomain).toBe('LABOR');
      expect(data.profile.profileFacts.employment_type).toBe('hợp đồng xác định thời hạn');
      expect(data.profile.memoryNotes).toHaveLength(1);
      expect(data.profile.memoryNotes[0].text).toBe('Đang hỏi về trợ cấp thôi việc');
    });
  });

  describe('Slice 2: Isolation, Resilience & Config', () => {
    it('Isolation: keeps multiple telegramId profiles completely isolated and supports shallow merge', async () => {
      const handler = createTestHandler();

      await handler.callTool('update_user_profile', {
        telegramId: '1001',
        preferredDomain: 'TRAFFIC',
        profileFacts: { vehicle_type: 'xe máy', city: 'TP.HCM' },
        note: 'Bị lập biên bản vượt đèn',
      });

      await handler.callTool('update_user_profile', {
        telegramId: '2002',
        preferredDomain: 'HOUSING',
        profileFacts: { role: 'người thuê trọ' },
        note: 'Hỏi hợp đồng thuê nhà',
      });

      const res2002 = await handler.callTool('get_user_profile', { telegramId: '2002' });
      const profile2002 = (res2002.structuredContent as any).profile;
      expect(profile2002.externalUserId).toBe('2002');
      expect(profile2002.profileFacts).toEqual({ role: 'người thuê trọ' });
      expect(profile2002.profileFacts.vehicle_type).toBeUndefined();
      expect(profile2002.memoryNotes).toHaveLength(1);
      expect(profile2002.memoryNotes[0].text).toBe('Hỏi hợp đồng thuê nhà');

      // Clear 2002 must not affect 1001, and shallow merge on 1001 preserves old keys
      await handler.callTool('update_user_profile', {
        telegramId: '2002',
        clearFacts: true,
      });
      await handler.callTool('update_user_profile', {
        telegramId: '1001',
        profileFacts: { license_class: 'A1' },
      });

      const res1001 = await handler.callTool('get_user_profile', { telegramId: '1001' });
      const profile1001 = (res1001.structuredContent as any).profile;
      expect(profile1001.profileFacts).toEqual({
        vehicle_type: 'xe máy',
        city: 'TP.HCM',
        license_class: 'A1',
      });
    });

    it('Resilience: rejects invalid telegramId, control chars, and handles store errors safely', async () => {
      const handler = createTestHandler();

      for (const badId of ['', '   ', undefined, '1001\nadmin', '1001\u0000']) {
        const res = await handler.callTool('get_user_profile', { telegramId: badId });
        expect(res.isError).toBe(true);
      }

      const failingStore: IUserProfileStore = {
        getProfile: async () => {
          throw new Error('Supabase connection timeout');
        },
        upsertProfile: async () => {
          throw new Error('Supabase write failed');
        },
        deleteProfile: async () => false,
      };
      const failingHandler = createTestHandler(failingStore);

      const getFail = await failingHandler.callTool('get_user_profile', { telegramId: '1001' });
      expect(getFail.isError).toBe(true);
      expect((getFail.structuredContent as any).error).toContain('Supabase connection timeout');

      const updateFail = await failingHandler.callTool('update_user_profile', {
        telegramId: '1001',
        note: 'Test',
      });
      expect(updateFail.isError).toBe(true);
      expect((updateFail.structuredContent as any).error).toContain('Supabase write failed');
    });

    it('Config: enforces custom UserProfileConfig bounds instead of hardcoded magic numbers', async () => {
      const customConfig: UserProfileConfig = {
        defaultChannel: 'api',
        maxExternalUserIdLength: 10,
        maxFactsPerUser: 2,
        maxFactKeyLength: 12,
        maxFactValueLength: 15,
        maxNotesPerUser: 2,
        maxNoteLength: 20,
      };
      const store = new InMemoryUserProfileStore(customConfig);
      const handler = createTestHandler(store, customConfig);

      // Exceeds maxExternalUserIdLength (10)
      const tooLongId = await handler.callTool('get_user_profile', { telegramId: '12345678901' });
      expect(tooLongId.isError).toBe(true);

      // Exceeds maxNoteLength (20)
      const tooLongNote = await handler.callTool('update_user_profile', {
        telegramId: 'u-1',
        note: 'Ghi chú này dài hơn 20 ký tự nhiều',
      });
      expect(tooLongNote.isError).toBe(true);

      // Exceeds maxFactsPerUser (2)
      const tooManyFacts = await handler.callTool('update_user_profile', {
        telegramId: 'u-1',
        profileFacts: { k1: 'v1', k2: 'v2', k3: 'v3' },
      });
      expect(tooManyFacts.isError).toBe(true);

      // Valid notes capped at maxNotesPerUser (2) and uses defaultChannel ('api')
      await handler.callTool('update_user_profile', {
        telegramId: 'u-1',
        profileFacts: { k1: 'v1' },
        note: 'Note 1',
      });
      await handler.callTool('update_user_profile', {
        telegramId: 'u-1',
        note: 'Note 2',
      });
      const finalRes = await handler.callTool('update_user_profile', {
        telegramId: 'u-1',
        note: 'Note 3',
      });
      const profile = (finalRes.structuredContent as any).profile;
      expect(profile.channel).toBe('api');
      expect(profile.memoryNotes.map((n: { text: string }) => n.text)).toEqual(['Note 2', 'Note 3']);
    });
  });

  describe('Slice 3: Supabase Integration & Persistent Session Continuity', () => {
    function createMockSupabaseClient() {
      const profileRows: any[] = [];
      const sessionRows: any[] = [];
      const messageRows: any[] = [];
      let seq = 1;

      const makeBuilder = (table: string) => {
        const filters: Record<string, unknown> = {};
        let insertPayload: any = null;
        let updatePayload: any = null;
        let isDelete = false;
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitNum: number | null = null;

        const execute = async () => {
          if (table === 'user_profiles') {
            if (isDelete) {
              const idx = profileRows.findIndex((r) =>
                Object.entries(filters).every(([k, v]) => r[k] === v)
              );
              if (idx >= 0) profileRows.splice(idx, 1);
              return { data: null, error: null };
            }
            if (insertPayload) {
              const now = new Date().toISOString();
              const existingIdx = profileRows.findIndex(
                (r) =>
                  r.channel === insertPayload.channel &&
                  r.external_user_id === insertPayload.external_user_id
              );
              const row = {
                id: existingIdx >= 0 ? profileRows[existingIdx].id : `prof-uuid-${seq++}`,
                created_at: existingIdx >= 0 ? profileRows[existingIdx].created_at : now,
                ...insertPayload,
                updated_at: now,
              };
              if (existingIdx >= 0) {
                profileRows[existingIdx] = row;
              } else {
                profileRows.push(row);
              }
              return { data: row, error: null };
            }
            const matched = profileRows.filter((r) =>
              Object.entries(filters).every(([k, v]) => r[k] === v)
            );
            return { data: matched, error: null };
          }

          if (table === 'chat_sessions') {
            if (insertPayload) {
              const now = new Date().toISOString();
              const row = {
                id: `sess-uuid-${seq++}`,
                created_at: now,
                updated_at: now,
                ...insertPayload,
              };
              sessionRows.push(row);
              return { data: row, error: null };
            }
            if (updatePayload) {
              const matched = sessionRows.filter((r) =>
                Object.entries(filters).every(([k, v]) => r[k] === v)
              );
              matched.forEach((r) => Object.assign(r, updatePayload));
              return { data: matched, error: null };
            }
            let matched = sessionRows.filter((r) =>
              Object.entries(filters).every(([k, v]) => r[k] === v)
            );
            if (orderCol) {
              matched = [...matched].sort((a, b) =>
                orderAsc
                  ? String(a[orderCol!]).localeCompare(String(b[orderCol!]))
                  : String(b[orderCol!]).localeCompare(String(a[orderCol!]))
              );
            }
            if (limitNum !== null) matched = matched.slice(0, limitNum);
            return { data: matched, error: null };
          }

          if (table === 'chat_messages') {
            if (insertPayload) {
              const row = {
                id: `msg-uuid-${seq++}`,
                created_at: new Date().toISOString(),
                ...insertPayload,
              };
              messageRows.push(row);
              return { data: row, error: null };
            }
            let matched = messageRows.filter((r) =>
              Object.entries(filters).every(([k, v]) => r[k] === v)
            );
            if (limitNum !== null) matched = matched.slice(0, limitNum);
            return { data: matched, error: null };
          }

          return { data: [], error: null };
        };

        const builder: any = {
          select: () => builder,
          insert: (payload: any) => {
            insertPayload = payload;
            return builder;
          },
          upsert: (payload: any) => {
            insertPayload = payload;
            return builder;
          },
          update: (payload: any) => {
            updatePayload = payload;
            return builder;
          },
          delete: () => {
            isDelete = true;
            return builder;
          },
          eq: (col: string, val: unknown) => {
            filters[col] = val;
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          limit: (n: number) => {
            limitNum = n;
            return builder;
          },
          single: async () => {
            const res = await execute();
            const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
            return { data: row, error: res.error };
          },
          maybeSingle: async () => {
            const res = await execute();
            const row = Array.isArray(res.data) ? res.data[0] ?? null : res.data;
            return { data: row, error: res.error };
          },
          then: (resolve: any, reject: any) => execute().then(resolve, reject),
        };
        return builder;
      };

      return {
        from: (table: string) => makeBuilder(table),
        _tables: { profileRows, sessionRows, messageRows },
      } as any;
    }

    it('persists and merges user profiles via SupabaseUserProfileStore', async () => {
      const mockSupabase = createMockSupabaseClient();
      const store = new SupabaseUserProfileStore(mockSupabase);

      const initial = await store.getProfile('1001');
      expect(initial).toBeNull();

      const created = await store.upsertProfile({
        externalUserId: '1001',
        preferredDomain: 'TRAFFIC',
        profileFacts: { vehicle_type: 'xe máy' },
        note: 'Vượt đèn đỏ',
      });
      expect(created.externalUserId).toBe('1001');
      expect(created.channel).toBe('telegram');
      expect(created.profileFacts).toEqual({ vehicle_type: 'xe máy' });
      expect(created.memoryNotes).toHaveLength(1);

      const updated = await store.upsertProfile({
        externalUserId: '1001',
        profileFacts: { city: 'TP.HCM' },
        note: 'Đã nhận biên bản',
      });
      expect(updated.id).toBe(created.id);
      expect(updated.profileFacts).toEqual({ vehicle_type: 'xe máy', city: 'TP.HCM' });
      expect(updated.memoryNotes).toHaveLength(2);

      const deleted = await store.deleteProfile('1001');
      expect(deleted).toBe(true);
      expect(await store.getProfile('1001')).toBeNull();
    });

    it('recovers existing chat_session by (telegramId, sessionId) after simulated Gateway restart', async () => {
      const mockSupabase = createMockSupabaseClient();
      const sessionStore = new SupabaseSessionStore(mockSupabase);
      const userProfileStore = new SupabaseUserProfileStore(mockSupabase);

      const sampleChunk: LegalChunk = {
        id: 'chunk-land-1',
        docNumber: '31/2024/QH15',
        domain: 'LAND',
        article: 'Điều 5',
        fullReference: 'Điều 5 Luật Đất đai 2024 (31/2024/QH15)',
        content: 'Nguyên tắc sử dụng đất đúng quy hoạch, tiết kiệm, hiệu quả.',
        keywords: ['đất đai'],
      };
      const searchEngine = new LegalSearchEngine([sampleChunk]);
      const policyProvider = new DefaultContractPolicyProvider();

      // Instance 1 before restart
      const handlerBeforeRestart = new CivicLawMcpHandler({
        searchEngine,
        policyProvider,
        sessionStore,
        userProfileStore,
      });

      const firstTurn = await handlerBeforeRestart.callTool('verify_legal_citations', {
        answerText: `Theo ${sampleChunk.fullReference}, việc sử dụng đất phải đúng quy hoạch.`,
        chunkIds: [sampleChunk.id],
        query: 'Nguyên tắc sử dụng đất là gì?',
        sessionId: 'tg:1001:main',
        telegramId: '1001',
      });
      const firstSessionId = (firstTurn.structuredContent as any).sessionId;
      expect(firstSessionId).toBeTruthy();
      expect(mockSupabase._tables.sessionRows).toHaveLength(1);
      expect(mockSupabase._tables.sessionRows[0].external_user_id).toBe('1001');
      expect(mockSupabase._tables.sessionRows[0].external_session_key).toBe('tg:1001:main');

      // Instance 2 after simulated restart (fresh externalSessionMap in RAM)
      const handlerAfterRestart = new CivicLawMcpHandler({
        searchEngine,
        policyProvider,
        sessionStore,
        userProfileStore,
      });

      const secondTurn = await handlerAfterRestart.callTool('verify_legal_citations', {
        answerText: `Căn cứ ${sampleChunk.fullReference}, cần sử dụng đất tiết kiệm.`,
        chunkIds: [sampleChunk.id],
        query: 'Có cần sử dụng tiết kiệm không?',
        sessionId: 'tg:1001:main',
        telegramId: '1001',
      });
      const secondSessionId = (secondTurn.structuredContent as any).sessionId;

      expect(secondSessionId).toBe(firstSessionId);
      expect(mockSupabase._tables.sessionRows).toHaveLength(1);
      expect(mockSupabase._tables.messageRows).toHaveLength(4);
    });
  });
});
