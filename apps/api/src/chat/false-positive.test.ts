import { describe, expect, it } from "vitest";
import { checkLocalModeration } from "./moderation.js";

describe("local moderation", () => {
  it.each([
    "over and in",
    "big and unbeaten knock",
    "four and it is gone",
    "what a shot!",
    "i m here",
    "Kohli killed it!"
  ])("allows %s", (text) => expect(checkLocalModeration(text).blocked).toBe(false));
  it.each([
    "c h u t i y a",
    "chuttttiya",
    "you gandu!",
    "\u0441hutiya",
    "m c",
    "b.c",
    "nobody wants you alive, go die in a ditch",
    "kill yourself"
  ])("blocks %s", (text) => expect(checkLocalModeration(text).blocked).toBe(true));
});
