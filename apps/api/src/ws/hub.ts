import type http from "node:http";
import {
  WsQuerySchema,
  type BallMessage,
  type WsMessage
} from "@krikbuzz/shared";
import { WebSocket, WebSocketServer } from "ws";
import { logger } from "../lib/logger.js";

export const MAX_BUFFERED_BYTES = 1024 * 1024; // 1 MB
export const DEFAULT_PING_INTERVAL_MS = 30_000;
export const WS_CLOSE_UNKNOWN_MATCH = 4404;

interface ClientEntry {
  ws: WebSocket;
  matchId: string;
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
}

export class WsHub {
  private readonly wss: WebSocketServer;
  private readonly rooms = new Map<string, Set<ClientEntry>>();
  private readonly options: Required<
    Pick<WsHubOptions, "matchExists" | "getBallsSince" | "maxBufferedBytes">
  >;
  private readonly pingTimer: ReturnType<typeof setInterval>;

  constructor(options: WsHubOptions) {
    this.options = {
      matchExists: options.matchExists,
      getBallsSince: options.getBallsSince,
      maxBufferedBytes: options.maxBufferedBytes ?? MAX_BUFFERED_BYTES
    };
    this.wss = new WebSocketServer({
      server: options.server,
      path: options.path ?? "/ws"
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

  private async handleConnection(
    ws: WebSocket,
    req: http.IncomingMessage
  ): Promise<void> {
    const reqUrl = new URL(req.url ?? "/ws", "http://localhost");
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

    const entry: ClientEntry = {
      ws,
      matchId,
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
    if (!room) return;
    room.delete(entry);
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
