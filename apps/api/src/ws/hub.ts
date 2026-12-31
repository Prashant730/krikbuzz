import type http from "node:http";
import {
  WsQuerySchema,
  type BallMessage,
  type WsMessage
} from "@krikbuzz/shared";
import { WebSocket, WebSocketServer } from "ws";
import { logger } from "../lib/logger.js";

export const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB
export const MAX_PAYLOAD_BYTES = 4096;
export const MAX_REPLAY_BUFFER_MESSAGES = 500;
export const DEFAULT_MAX_CONNECTIONS = 5_000;
export const DEFAULT_MAX_CONNECTIONS_PER_IP = 200;
export const DEFAULT_PING_INTERVAL_MS = 30_000;
export const WS_CLOSE_UNKNOWN_MATCH = 4404;

interface ClientEntry {
  ws: WebSocket;
  matchId: string;
  ip: string;
  isAlive: boolean;
  mode: "buffering" | "live";
  buffer: WsMessage[];
}

export interface WsHubOptions {
  server: http.Server;
  path?: string;
  matchExists: (matchId: string) => Promise<boolean>;
  getBallsSince: (matchId: string, since: number) => Promise<BallMessage[]>;
  pingIntervalMs?: number;
  maxBufferedBytes?: number;
  maxConnections?: number;
  maxConnectionsPerIp?: number;
  maxReplayBuffer?: number;
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientEntry>>();
  private readonly ipCounts = new Map<string, number>();
  private readonly options: Required<
    Pick<
      WsHubOptions,
      | "matchExists"
      | "getBallsSince"
      | "maxBufferedBytes"
      | "maxConnections"
      | "maxConnectionsPerIp"
      | "maxReplayBuffer"
    >
  >;
  private readonly pingTimer: ReturnType<typeof setInterval>;

  constructor(options: WsHubOptions) {
    this.options = {
      matchExists: options.matchExists,
      getBallsSince: options.getBallsSince,
      maxBufferedBytes: options.maxBufferedBytes ?? MAX_BUFFERED_BYTES,
      maxConnections: options.maxConnections ?? DEFAULT_MAX_CONNECTIONS,
      maxConnectionsPerIp:
        options.maxConnectionsPerIp ?? DEFAULT_MAX_CONNECTIONS_PER_IP,
      maxReplayBuffer: options.maxReplayBuffer ?? MAX_REPLAY_BUFFER_MESSAGES
    };
    this.wss = new WebSocketServer({
      server: options.server,
      path: options.path ?? "/ws",
      maxPayload: MAX_PAYLOAD_BYTES
    });

    this.wss.on("connection", (ws, req) => {
      void this.handleConnection(ws, req);
    });

    const pingMs = options.pingIntervalMs ?? DEFAULT_PING_INTERVAL_MS;
    this.pingTimer = setInterval(() => {
      this.sweepConnections();
    }, pingMs);
    this.pingTimer.unref();
  }

  private getClientIp(req: http.IncomingMessage): string {
    const forwarded = req.headers["x-forwarded-for"];
    if (process.env.NODE_ENV === "production" && typeof forwarded === "string") {
      const parts = forwarded
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      const last = parts[parts.length - 1];
      if (last) return last;
    }
    return req.socket.remoteAddress ?? "unknown";
  }

  private async handleConnection(
    ws: WebSocket,
    req: http.IncomingMessage
  ): Promise<void> {
    ws.on("error", (err) => logger.warn({ err }, "WS client error"));

    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url ?? "/ws", "http://localhost");
    } catch {
      ws.close(WS_CLOSE_UNKNOWN_MATCH, "Invalid match query");
      return;
    }

    const ip = this.getClientIp(req);
    const currentIpCount = this.ipCounts.get(ip) ?? 0;
    if (
      this.getClientCount() >= this.options.maxConnections ||
      currentIpCount >= this.options.maxConnectionsPerIp
    ) {
      ws.close(1013, "Too many connections");
      return;
    }

    const parsed = WsQuerySchema.safeParse({
      matchId: reqUrl.searchParams.get("matchId") ?? "",
      since: reqUrl.searchParams.get("since") ?? undefined
    });
    if (!parsed.success) {
      ws.close(WS_CLOSE_UNKNOWN_MATCH, "Invalid match query");
      return;
    }

    const { matchId, since } = parsed.data;
    const exists = await this.options.matchExists(matchId).catch(() => false);
    if (!exists) {
      ws.close(WS_CLOSE_UNKNOWN_MATCH, "Match not found");
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) {
      return;
    }

    // Re-check connection caps after async matchExists lookup
    const ipAfter = this.ipCounts.get(ip) ?? 0;
    if (
      this.getClientCount() >= this.options.maxConnections ||
      ipAfter >= this.options.maxConnectionsPerIp
    ) {
      ws.close(1013, "Too many connections");
      return;
    }

    const entry: ClientEntry = {
      ws,
      matchId,
      ip,
      isAlive: true,
      mode: since === undefined ? "live" : "buffering",
      buffer: []
    };

    ws.on("pong", () => {
      entry.isAlive = true;
    });
    ws.on("close", () => {
      this.removeClient(entry);
    });
    ws.on("error", () => {
      this.removeClient(entry);
    });

    let room = this.rooms.get(matchId);
    if (!room) {
      room = new Set<ClientEntry>();
      this.rooms.set(matchId, room);
    }
    room.add(entry);
    this.ipCounts.set(ip, ipAfter + 1);

    if (since === undefined) {
      return;
    }

    try {
      const stored = await this.options.getBallsSince(matchId, since);
      if (ws.readyState !== WebSocket.OPEN) {
        this.removeClient(entry);
        return;
      }
      stored.sort((a, b) => a.seq - b.seq);

      const sentBallSeqs = new Set<number>();
      for (const ball of stored) {
        this.sendRaw(entry, JSON.stringify(ball));
        sentBallSeqs.add(ball.seq);
      }

      // Flush buffered messages without duplicate balls
      while (entry.buffer.length > 0) {
        const msg = entry.buffer.shift()!;
        if (msg.type === "ball" && sentBallSeqs.has(msg.seq)) {
          continue;
        }
        this.sendRaw(entry, JSON.stringify(msg));
        if (msg.type === "ball") {
          sentBallSeqs.add(msg.seq);
        }
      }
      entry.mode = "live";
    } catch (err) {
      logger.error({ err, matchId }, "WS replay failed");
      ws.close(1011, "Replay failed");
      this.removeClient(entry);
    }
  }

  private removeClient(entry: ClientEntry): void {
    const room = this.rooms.get(entry.matchId);
    if (!room || !room.delete(entry)) return;
    const ipCount = (this.ipCounts.get(entry.ip) ?? 1) - 1;
    if (ipCount <= 0) this.ipCounts.delete(entry.ip);
    else this.ipCounts.set(entry.ip, ipCount);
    if (room.size === 0) {
      this.rooms.delete(entry.matchId);
    }
  }

  private sendRaw(entry: ClientEntry, payload: string): void {
    if (entry.ws.readyState !== WebSocket.OPEN) {
      this.removeClient(entry);
      return;
    }
    if (entry.ws.bufferedAmount > this.options.maxBufferedBytes) {
      entry.ws.terminate();
      this.removeClient(entry);
      return;
    }
    entry.ws.send(payload);
  }

  broadcast(matchId: string, msg: WsMessage): void {
    const room = this.rooms.get(matchId);
    if (!room || room.size === 0) return;

    const payload = JSON.stringify(msg);
    for (const entry of Array.from(room)) {
      if (entry.mode === "buffering") {
        if (entry.buffer.length >= this.options.maxReplayBuffer) {
          entry.ws.close(1013, "Replay buffer overflow");
          this.removeClient(entry);
          continue;
        }
        entry.buffer.push(msg);
      } else {
        this.sendRaw(entry, payload);
      }
    }
  }

  sweepConnections(): void {
    for (const room of this.rooms.values()) {
      for (const entry of Array.from(room)) {
        if (
          !entry.isAlive ||
          entry.ws.bufferedAmount > this.options.maxBufferedBytes
        ) {
          entry.ws.terminate();
          this.removeClient(entry);
          continue;
        }
        entry.isAlive = false;
        entry.ws.ping();
      }
    }
  }

  getClientCount(matchId?: string): number {
    if (matchId !== undefined) {
      return this.rooms.get(matchId)?.size ?? 0;
    }
    let total = 0;
    for (const room of this.rooms.values()) total += room.size;
    return total;
  }

  async close(): Promise<void> {
    clearInterval(this.pingTimer);
    for (const room of this.rooms.values()) {
      for (const entry of room) {
        entry.ws.close(1001, "Server shutting down");
      }
    }
    this.rooms.clear();
    await new Promise<void>((resolve) => {
      this.wss.close(() => resolve());
    });
  }
}
