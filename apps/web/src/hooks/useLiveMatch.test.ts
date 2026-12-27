import type { BallMessage } from "@krikbuzz/shared";
import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi
} from "vitest";
import { apiRequest } from "@/lib/api-fetch";
import { useAuthStore } from "@/lib/auth-store";
import { buildWsUrl, mergeBalls } from "@/lib/match-state";
import { MOCK_BALLS, MOCK_MATCH, MOCK_USER } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { useLiveMatch } from "./useLiveMatch";

function ball(seq: number, cycle = 1): BallMessage {
  return {
    ...MOCK_BALLS[0]!,
    seq,
    cycle
  };
}

class FakeWebSocket extends EventTarget {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  readyState = 0;

  constructor(url: string) {
    super();
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  send() {
    // noop
  }

  close() {
    this.readyState = 3;
  }

  emitOpen() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }

  emitMessage(data: unknown) {
    this.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify(data) })
    );
  }

  emitError() {
    this.dispatchEvent(new Event("error"));
  }

  emitClose() {
    this.readyState = 3;
    this.dispatchEvent(new CloseEvent("close"));
  }
}

beforeAll(() => {
  server.listen({ onUnhandledFrame: "bypass" });
});

afterEach(() => {
  server.resetHandlers();
  FakeWebSocket.instances = [];
  useAuthStore.getState().clearSession();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

afterAll(() => {
  server.close();
});

describe("mergeBalls pure logic", () => {
  it("drops duplicates and sorts out-of-order balls", () => {
    const start = { cycle: 1, lastSeq: 2, balls: [ball(1), ball(2)] };
    const result = mergeBalls(start, [ball(2), ball(4), ball(3), ball(3)]);
    expect(result.next.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4]);
    expect(result.next.lastSeq).toBe(4);
    expect(result.reset).toBe(false);
    expect(result.gapFromSeq).toBeNull();
  });

  it("detects a sequence gap when a ball skips ahead", () => {
    const start = { cycle: 1, lastSeq: 2, balls: [ball(1), ball(2)] };
    const result = mergeBalls(start, [ball(5)]);
    expect(result.gapFromSeq).toBe(2);
    expect(result.next.balls.map((b) => b.seq)).toEqual([1, 2, 5]);
  });

  it("resets buffered balls when a newer cycle arrives", () => {
    const start = { cycle: 1, lastSeq: 120, balls: [ball(119), ball(120)] };
    const result = mergeBalls(start, [ball(121, 2)]);
    expect(result.reset).toBe(true);
    expect(result.next.cycle).toBe(2);
    expect(result.next.balls.map((b) => b.seq)).toEqual([121]);
    expect(result.next.lastSeq).toBe(121);
  });

  it("builds WS URL with newest since parameter", () => {
    expect(buildWsUrl("ws://api.example.com/", "demo", 42)).toBe(
      "ws://api.example.com/ws?matchId=demo&since=42"
    );
  });
});

describe("useLiveMatch hook", () => {
  it("loads from cycleStartSeq, connects with since=lastSeq, refills gaps, and rebuilds URL on reconnect", async () => {
    vi.stubGlobal("WebSocket", FakeWebSocket);

    const requestedSince: string[] = [];
    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [{ ...MOCK_MATCH, cycleStartSeq: 0, lastSeq: 2 }]
        })
      ),
      http.get("/api/matches/:id/balls", ({ request }) => {
        const since = new URL(request.url).searchParams.get("since") ?? "0";
        requestedSince.push(since);
        if (since === "0") {
          return HttpResponse.json({ balls: [ball(1), ball(2)] });
        }
        if (since === "2") {
          return HttpResponse.json({ balls: [ball(3), ball(4)] });
        }
        return HttpResponse.json({ balls: [] });
      })
    );

    const { result } = renderHook(() =>
      useLiveMatch({ wsBaseUrl: "ws://localhost:3000" })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(requestedSince[0]).toBe("0");
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(FakeWebSocket.instances[0]!.url).toBe(
      "ws://localhost:3000/ws?matchId=demo&since=2"
    );

    const ws1 = FakeWebSocket.instances[0]!;
    act(() => {
      ws1.emitOpen();
      // Duplicate 2 and out-of-order/gap 4 (missing 3)
      ws1.emitMessage(ball(2));
      ws1.emitMessage(ball(4));
    });

    await waitFor(() => {
      expect(result.current.balls.map((b) => b.seq)).toEqual([1, 2, 3, 4]);
    });

    // Cycle reset
    act(() => {
      ws1.emitMessage(ball(5, 2));
    });
    expect(result.current.balls.map((b) => b.seq)).toEqual([5]);

    // Trigger reconnect -> partysocket creates new socket using newest seq=5
    act(() => {
      ws1.emitClose();
    });

    await waitFor(
      () => {
        expect(FakeWebSocket.instances.length).toBeGreaterThanOrEqual(2);
      },
      { timeout: 3000 }
    );
    expect(FakeWebSocket.instances[1]!.url).toBe(
      "ws://localhost:3000/ws?matchId=demo&since=5"
    );
  });

  it("polls every 2 seconds after repeated socket failures", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("WebSocket", FakeWebSocket);

    let pollCount = 0;
    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [{ ...MOCK_MATCH, cycleStartSeq: 0, lastSeq: 1 }]
        })
      ),
      http.get("/api/matches/:id/balls", ({ request }) => {
        const since = Number(
          new URL(request.url).searchParams.get("since") ?? "0"
        );
        if (since === 0) {
          return HttpResponse.json({ balls: [ball(1)] });
        }
        pollCount += 1;
        return HttpResponse.json({ balls: [ball(2)] });
      })
    );

    const { result } = renderHook(() =>
      useLiveMatch({ wsBaseUrl: "ws://localhost:3000" })
    );

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });

    const ws1 = FakeWebSocket.instances[0]!;
    act(() => {
      ws1.emitError();
      ws1.emitClose();
    });
    expect(result.current.connectionStatus).toBe("reconnecting");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });

    expect(pollCount).toBeGreaterThanOrEqual(1);
    expect(result.current.balls.map((b) => b.seq)).toEqual([1, 2]);
  });

  it("clears auth session automatically on HTTP 401 when token is present", async () => {
    useAuthStore.getState().setSession("expired-token", MOCK_USER);
    server.use(
      http.get("/api/protected", () =>
        HttpResponse.json(
          { error: { code: "UNAUTHORIZED", message: "Token expired" } },
          { status: 401 }
        )
      )
    );

    await expect(apiRequest("/api/protected")).rejects.toThrow("Token expired");
    expect(useAuthStore.getState().token).toBeNull();
    expect(useAuthStore.getState().user).toBeNull();
  });

  it("detects gap relative to cycleStartSeq when buffer starts empty", () => {
    const res = mergeBalls(
      { cycle: 2, lastSeq: 240, balls: [] },
      [ball(245, 2)]
    );
    expect(res.gapFromSeq).toBe(240);
    expect(res.next.balls.map((b) => b.seq)).toEqual([245]);
  });
});
