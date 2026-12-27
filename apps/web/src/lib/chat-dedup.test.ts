import type { ChatMessage } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { mergeChatMessages } from "./chat-dedup";

describe("mergeChatMessages", () => {
  it("deduplicates replayed messages by id and keeps chronological order", () => {
    const m1: ChatMessage = {
      type: "chat",
      id: "c1",
      matchId: "m1",
      userId: "u1",
      name: "Riya",
      text: "Nice shot!",
      createdAt: "2026-12-26T12:00:01.000Z"
    };
    const m2: ChatMessage = {
      ...m1,
      id: "c2",
      text: "Six!",
      createdAt: "2026-12-26T12:00:05.000Z"
    };
    expect(mergeChatMessages([m1], [m2, m1]).map((m) => m.id)).toEqual([
      "c1",
      "c2"
    ]);

    const tieB = { ...m1, id: "c-b", createdAt: m1.createdAt };
    const tieA = { ...m1, id: "c-a", createdAt: m1.createdAt };
    expect(mergeChatMessages([tieB], [tieA]).map((m) => m.id)).toEqual([
      "c-a",
      "c-b"
    ]);
  });
});
