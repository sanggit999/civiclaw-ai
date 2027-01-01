import { describe, it, expect, vi, afterEach } from 'vitest';
import { createServer, Server, ServerResponse, IncomingMessage } from 'node:http';
import { AddressInfo } from 'node:net';
import { createClient } from '@supabase/supabase-js';
import { fetchGatewayHealth } from '../../../admin/lib/api-client';
import { HealthController } from '../../../src/api/controllers/health-controller.js';

/** Giới hạn ping dùng trong test, đủ ngắn để ca "treo" chạy nhanh */
const TEST_TIMEOUT_MS = 300;

let database: Server | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
  database?.closeAllConnections();
  database?.close();
  database = undefined;
});

/** Client supabase-js thật, trỏ vào server giả đóng vai DB */
async function clientFor(respond: (res: ServerResponse) => void) {
  database = createServer((_req, res) => respond(res));
  await new Promise<void>((resolve) => database!.listen(0, '127.0.0.1', resolve));
  const { port } = database.address() as AddressInfo;
  return createClient(`http://127.0.0.1:${port}`, 'test-key');
}

async function callHealth(controller: HealthController) {
  let statusCode = 0;
  let raw = '';
  const res = {
    writeHead: (code: number) => {
      statusCode = code;
      return res;
    },
    setHeader: () => {},
    end: (data: string) => {
      raw = data;
    },
  } as unknown as ServerResponse;
  await controller.handleHealth({} as IncomingMessage, res);
  return { statusCode, raw, body: JSON.parse(raw) };
}

const json = (code: number, body: unknown) => (res: ServerResponse) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

describe('Spec 051 - /health phản ánh DB', () => {
  it('DB truy vấn được thì ok', async () => {
    const client = await clientFor(json(200, [{ code: 'TRAFFIC' }]));
    const { body } = await callHealth(new HealthController(client));
    expect(body.status).toBe('ok');
    expect(body.database).toMatchObject({ connected: true, status: 'healthy' });
  });

  it('DB trả lỗi thì degraded, HTTP 200, không lộ thông báo lỗi', async () => {
    const client = await clientFor(json(400, { message: 'relation secret_table does not exist' }));
    const { statusCode, raw, body } = await callHealth(new HealthController(client));
    expect(statusCode).toBe(200);
    expect(body.status).toBe('degraded');
    expect(body.dependencies.database).toBe('degraded');
    expect(raw).not.toContain('secret_table');
  });

  it('DB trả 503 thì degraded, không tự thử lại', async () => {
    let calls = 0;
    const client = await clientFor((res) => {
      calls += 1;
      json(503, { message: 'service unavailable' })(res);
    });
    const { body } = await callHealth(new HealthController(client));
    expect(body.dependencies.database).toBe('degraded');
    expect(calls).toBe(1);
  });

  it('404 thân rỗng (URL trỏ nhầm chỗ) không được coi là ok', async () => {
    const client = await clientFor((res) => {
      res.writeHead(404);
      res.end();
    });
    const { body } = await callHealth(new HealthController(client));
    expect(body.status).toBe('degraded');
  });

  it('DB treo thì unreachable trong giới hạn thời gian', async () => {
    const client = await clientFor(() => {});
    const startedAt = Date.now();
    const { body } = await callHealth(
      new HealthController(client, { dbTimeoutMs: TEST_TIMEOUT_MS })
    );
    expect(body.status).toBe('degraded');
    expect(body.database).toMatchObject({ connected: false, status: 'unreachable' });
    expect(Date.now() - startedAt).toBeLessThan(TEST_TIMEOUT_MS * 5);
  });

  it('không cấu hình DB thì not_configured và degraded', async () => {
    const { body } = await callHealth(new HealthController());
    expect(body.status).toBe('degraded');
    expect(body.database).toMatchObject({ connected: false, status: 'not_configured' });
  });
});

describe('Spec 051 - admin hỏi /health', () => {
  it('không để trình duyệt xếp hàng hai lần hỏi trùng nhau (quá hạn thành "Mất kết nối")', async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'degraded' }), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
    vi.stubGlobal('fetch', fetchSpy);
    await fetchGatewayHealth();
    expect(fetchSpy.mock.calls[0][1]).toMatchObject({ cache: 'no-store' });
  });
});
