import { expect, test, vi } from "vitest";
import type { ConfirmedProfile } from "./profile.contract";
import { provisionProfile } from "./provision-profile";

test("provisions a normalized profile with one timestamp used for creation and update", async () => {
  const putIfAbsent = vi.fn();
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));
    await provisionProfile({ sub: "buyer-1", email: " buyer@example.com ", name: " Ana " }, { putIfAbsent });
    expect(putIfAbsent).toHaveBeenCalledExactlyOnceWith({
      sub: "buyer-1", email: "buyer@example.com", name: "Ana",
      createdAt: "2026-05-01T12:00:00.000Z", updatedAt: "2026-05-01T12:00:00.000Z",
    });
  } finally {
    vi.useRealTimers();
  }
});

const missingFields = ["sub", "email", "name"] as const;
test.each(missingFields)("does not write a profile with missing %s", async (field) => {
  const putIfAbsent = vi.fn();
  const input: ConfirmedProfile = { sub: "buyer-1", email: "buyer@example.com", name: "Ana" };

  await expect(provisionProfile({ ...input, [field]: "" }, { putIfAbsent })).rejects.toThrow("Incomplete confirmed profile");
  expect(putIfAbsent).not.toHaveBeenCalled();
});
