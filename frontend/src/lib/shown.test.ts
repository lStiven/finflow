import { describe, expect, it } from "vitest";
import { blockState } from "@/lib/shown";

describe("blockState", () => {
  it("waits only while it has never had anything", () => {
    expect(blockState({ ready: false, held: false, failed: false })).toBe("waiting");
  });

  it("keeps the last answer while the next one comes", () => {
    expect(blockState({ ready: false, held: true, failed: false })).toBe("refreshing");
  });

  it("does not leave an old figure under a filter that failed", () => {
    expect(blockState({ ready: false, held: true, failed: true })).toBe("failed");
  });

  it("is ready with an answer, whatever failed behind it", () => {
    expect(blockState({ ready: true, held: true, failed: true })).toBe("ready");
  });
});
