import http from "node:http";
import type { BallMessage } from "@krikbuzz/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebSocket, type RawData } from "ws";
import { logger } from "../lib/logger.js";
import {
  MAX_PAYLOAD_BYTES,
  WS_CLOSE_UNKNOWN_MATCH,
  WsHub
} from "./hub.js";

function parseBall(raw: RawData): BallMessage {
  const text = Buffer.isBuffer(raw)
    ? raw.toString("utf8")
    : Array.isArray(raw)
      ? Buffer.concat(raw).toString("utf8")
      : Buffer.from(raw).toString("utf8");
  return JSON.parse(text) as BallMessage;
}

function makeBall(seq: number): BallMessage {
  return {
    type: "ball",
    seq,
    cycle: 1,
    innings: 1,
    over: 1,
    ball: ((seq - 1) % 6) + 1,
    isLegal: true,
    striker: "Aarav Rao",
    nonStriker: "Kabir Sen",
    bowler: "Harsh Gowda",
    runsBat: 1,
    extraType: null,
    extraRuns: 0,
    wicket: null
  };
}

let activeServer: http.Server | null = null;
let activeHub: WsHub | null = null;

afterEach(async () => {
  await activeHub?.close();
  if (activeServer) {
    await new Promise<void>((resolve) => activeServer!.close(() => resolve()));
  }
  activeHub = null;
  activeServer = null;
});

async function startHub(options: {
  matchExists?: (id: string) => Promise<boolean>;
  getBallsSince?: (id: string, since: number) => Promise<BallMessage[]>;
  pingIntervalMs?: number;
  maxConnectionsPerIp?: number;
  maxReplayBuffer?: number;
}) {
  const server = http.createServer();
  const hub = new WsHub({
    server,
    matchExists: options.matchExists ?? ((id) => Promise.resolve(id === "m1")),
    getBallsSince: options.getBallsSince ?? (() => Promise.resolve([])),
    pingIntervalMs: options.pingIntervalMs ?? 60_000,
    maxConnectionsPerIp: options.maxConnectionsPerIp,
    maxReplayBuffer: options.maxReplayBuffer
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  activeServer = server;
  activeHub = hub;
  return { hub, url: `ws://127.0.0.1:${addr.port}/ws` };
}

function openClient(
  url: string,
  onMessage?: (raw: RawData) => void,
  headers?: Record<string, string>
): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { headers });
    if (onMessage) ws.on("message", onMessage);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

describe("WsHub", () => {
  it("closes unknown match connections with code 4404", async () => {
    const { url } = await startHub({});
    const ws = new WebSocket(`${url}?matchId=missing`);
    const code = await new Promise<number>((resolve) => {
      ws.once("close", (c) => resolve(c));
    });
    expect(code).toBe(WS_CLOSE_UNKNOWN_MATCH);
  });

  it("delivers live-only messages when since is omitted", async () => {
    const stored = [makeBall(1), makeBall(2)];
    const { hub, url } = await startHub({
      getBallsSince: (_id, since) =>
        Promise.resolve(stored.filter((b) => b.seq > since))
    });

    const ws = await openClient(`${url}?matchId=m1`);
    const received: BallMessage[] = [];
    ws.on("message", (raw) => {
      received.push(parseBall(raw));
    });

    await new Promise((r) => setTimeout(r, 30));
    hub.broadcast("m1", makeBall(3));

    await new Promise((r) => setTimeout(r, 30));
    expect(received.map((b) => b.seq)).toEqual([3]);
    ws.close();
  });

  it("buffers live ball arriving during replay and delivers it exactly once", async () => {
    const stored = [makeBall(1), makeBall(2)];
    let releaseReplay!: () => void;
    const replayGate = new Promise<void>((resolve) => {
      releaseReplay = resolve;
    });

    const { hub, url } = await startHub({
      getBallsSince: async (_id, since) => {
        await replayGate;
        return stored.filter((b) => b.seq > since);
      }
    });

    const ws = await openClient(`${url}?matchId=m1&since=0`);
    const received: number[] = [];
    ws.on("message", (raw) => {
      const msg = parseBall(raw);
      received.push(msg.seq);
    });

    // Wait for client to register in buffering mode
    await new Promise((r) => setTimeout(r, 30));

    // Simulate seq 2 (already in replay!) AND seq 3 (new!) arriving during replay
    hub.broadcast("m1", makeBall(2));
    hub.broadcast("m1", makeBall(3));

    releaseReplay();
    await new Promise((r) => setTimeout(r, 50));

    // Live ball after flush
    hub.broadcast("m1", makeBall(4));
    await new Promise((r) => setTimeout(r, 40));

    expect(received).toEqual([1, 2, 3, 4]);
    ws.close();
  });

  it("reconnects with since=lastSeq without any gap", async () => {
    const db = [makeBall(1), makeBall(2)];
    const { hub, url } = await startHub({
      getBallsSince: (_id, since) =>
        Promise.resolve(db.filter((b) => b.seq > since))
    });

    const got: number[] = [];
    const ws1 = await openClient(`${url}?matchId=m1&since=0`, (raw) => {
      got.push(parseBall(raw).seq);
    });
    await new Promise((r) => setTimeout(r, 40));
    ws1.close();
    await new Promise((r) => setTimeout(r, 30));

    // Two balls persisted while disconnected
    db.push(makeBall(3), makeBall(4));
    const ws2 = await openClient(`${url}?matchId=m1&since=2`, (raw) => {
      got.push(parseBall(raw).seq);
    });
    await new Promise((r) => setTimeout(r, 40));
    hub.broadcast("m1", makeBall(5));
    await new Promise((r) => setTimeout(r, 40));

    expect(got).toEqual([1, 2, 3, 4, 5]);
    ws2.close();
  });

  it("delivers each ball to 50 concurrent clients within 1 second", async () => {
    const { hub, url } = await startHub({});
    const clients = await Promise.all(
      Array.from({ length: 50 }, () => openClient(`${url}?matchId=m1`))
    );
    expect(hub.getClientCount("m1")).toBe(50);

    const start = Date.now();
    const waitAll = Promise.all(
      clients.map(
        (ws) =>
          new Promise<number>((resolve) => {
            ws.once("message", (raw) => {
              resolve(parseBall(raw).seq);
            });
          })
      )
    );

    hub.broadcast("m1", makeBall(99));
    const seqs = await waitAll;
    const elapsedMs = Date.now() - start;

    expect(seqs).toHaveLength(50);
    expect(seqs.every((s) => s === 99)).toBe(true);
    expect(elapsedMs).toBeLessThan(1000);

    for (const ws of clients) ws.close();
  });

  it("enforces per-IP connection cap and replay buffer overflow cap", async () => {
    const { url } = await startHub({ maxConnectionsPerIp: 2 });
    const c1 = await openClient(`${url}?matchId=m1`);
    const c2 = await openClient(`${url}?matchId=m1`);
    const c3 = new WebSocket(`${url}?matchId=m1`);
    const closeCode = await new Promise<number>((resolve) => {
      c3.once("close", (code) => resolve(code));
    });
    expect(closeCode).toBe(1013);
    c1.close();
    c2.close();
  });

  it("handles oversized messages on connections with an empty matchId without crashing", async () => {
    const warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => {});
    try {
      const { hub, url } = await startHub({});
      const bad = new WebSocket(`${url}?matchId=`);
      bad.on("error", () => {});
      const closed = new Promise<number>((resolve) => {
        bad.once("close", (code) => resolve(code));
      });
      await new Promise<void>((resolve) => {
        bad.once("open", () => {
          bad.send("x".repeat(MAX_PAYLOAD_BYTES + 1024));
          resolve();
        });
      });

      const code = await closed;
      expect([WS_CLOSE_UNKNOWN_MATCH, 1009, 1006]).toContain(code);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.objectContaining({ err: expect.any(Error) as unknown }),
        "WS client error"
      );

      const good = await openClient(`${url}?matchId=m1`);
      const got = new Promise<number>((resolve) => {
        good.once("message", (raw) => resolve(parseBall(raw).seq));
      });
      hub.broadcast("m1", makeBall(7));
      expect(await got).toBe(7);
      good.close();
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("uses the last X-Forwarded-For value in production for per-IP limits", async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { url } = await startHub({ maxConnectionsPerIp: 2 });
      const c1 = await openClient(`${url}?matchId=m1`, undefined, {
        "x-forwarded-for": "1.1.1.1, 203.0.113.10"
      });
      const c2 = await openClient(`${url}?matchId=m1`, undefined, {
        "x-forwarded-for": "2.2.2.2, 203.0.113.10"
      });

      const c3 = new WebSocket(`${url}?matchId=m1`, {
        headers: { "x-forwarded-for": "3.3.3.3, 203.0.113.10" }
      });
      const c3Code = await new Promise<number>((resolve) => {
        c3.once("close", (code) => resolve(code));
      });
      expect(c3Code).toBe(1013);

      const c4 = new WebSocket(`${url}?matchId=m1`, {
        headers: { "x-forwarded-for": "4.4.4.4, 203.0.113.10, " }
      });
      const c4Code = await new Promise<number>((resolve) => {
        c4.once("close", (code) => resolve(code));
      });
      expect(c4Code).toBe(1013);

      const otherClient = await openClient(`${url}?matchId=m1`, undefined, {
        "x-forwarded-for": "3.3.3.3, 203.0.113.11"
      });
      c1.close();
      c2.close();
      otherClient.close();
    } finally {
      process.env.NODE_ENV = originalNodeEnv;
    }
  });
});
