import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { VoiceAskButton } from "@/components/VoiceAskButton";
import {
  urlBase64ToUint8Array,
  WicketPushButton
} from "@/components/WicketPushButton";
import { saveScorecardSnapshot } from "@/lib/offline-cache";
import { MOCK_MATCH } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { LivePage } from "./LivePage";

beforeAll(() => server.listen({ onUnhandledFrame: "bypass" }));
afterEach(() => {
  server.resetHandlers();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  cleanup();
});
afterAll(() => server.close());

describe("Phase 19 bonus features", () => {
  it("shows cached offline scorecard with last-update time when network fails", async () => {
    saveScorecardSnapshot(MOCK_MATCH);
    server.use(
      http.get("/api/matches", () => HttpResponse.error())
    );

    render(
      <MemoryRouter>
        <LivePage enableSocket={false} />
      </MemoryRouter>
    );
    expect(await screen.findByText(/Offline scorecard · Last updated/)).toBeInTheDocument();
    expect(screen.getByTestId("score-total")).toHaveTextContent("112/3");
  });

  it("handles notification permission denied gracefully", async () => {
    const requestPermission = vi.fn(() => Promise.resolve("denied" as NotificationPermission));
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission
    });

    const user = userEvent.setup();
    render(<WicketPushButton />);
    await user.click(screen.getByRole("button", { name: "Wicket alerts" }));
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByText(/Wicket alerts blocked/)
    ).toBeInTheDocument();
  });

  it("hides voice Ask button completely when SpeechRecognition is unsupported", () => {
    const { container } = render(<VoiceAskButton onTranscript={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("populates transcript when Web Speech API is supported", async () => {
    class MockSpeechRecognition {
      lang = "";
      interimResults = false;
      maxAlternatives = 1;
      onresult: ((e: { results: Array<Array<{ transcript: string }>> }) => void) | null = null;
      onerror: (() => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        this.onresult?.({ results: [[{ transcript: "What is the score?" }]] });
        this.onend?.();
      }
    }
    vi.stubGlobal("SpeechRecognition", MockSpeechRecognition);

    const onTranscript = vi.fn();
    const user = userEvent.setup();
    render(<VoiceAskButton onTranscript={onTranscript} />);

    await user.click(screen.getByRole("button", { name: "Ask by voice" }));
    expect(onTranscript).toHaveBeenCalledWith("What is the score?");
  });

  it("decodes base64url VAPID public keys into Uint8Array", () => {
    // "hi!?" -> base64 "aGkhPw==" -> base64url "aGkhPw"
    expect(Array.from(urlBase64ToUint8Array("aGkhPw"))).toEqual([
      104, 105, 33, 63
    ]);
    // URL-safe chars '-' and '_' decode properly
    expect(Array.from(urlBase64ToUint8Array("-_-_"))).toEqual([251, 255, 191]);
  });
});
