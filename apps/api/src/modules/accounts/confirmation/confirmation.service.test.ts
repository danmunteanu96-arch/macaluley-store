import { expect, test, vi } from "vitest";
import { ConfirmationError } from "./confirmation.errors";
import { ConfirmationService } from "./confirmation.service";

test("confirm uses the normalized email and keeps leading zeros in the code", async () => {
  const confirm = vi.fn(async () => {});
  const service = new ConfirmationService({ confirm, resend: vi.fn() });

  await service.confirm({ email: " ANA@example.com ", code: "001234" });

  expect(confirm).toHaveBeenCalledExactlyOnceWith({ email: "ana@example.com", code: "001234" });
});

test("resend returns the same response when the account is not eligible", async () => {
  const resend = vi.fn<(email: string) => Promise<void>>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new ConfirmationError("resend_not_available"));
  const service = new ConfirmationService({ confirm: vi.fn(), resend });

  await expect(service.resend("ANA@example.com")).resolves.toEqual({ status: "accepted" });
  await expect(service.resend(" OTHER@example.com ")).resolves.toEqual({ status: "accepted" });
  expect(resend.mock.calls).toEqual([["ana@example.com"], ["other@example.com"]]);
});

test("resend does not hide rate limiting or service failures", async () => {
  for (const reason of ["rate_limited", "unavailable"] as const) {
    const error = new ConfirmationError(reason);
    const service = new ConfirmationService({ confirm: vi.fn(), resend: vi.fn().mockRejectedValue(error) });
    await expect(service.resend("ana@example.com")).rejects.toBe(error);
  }
});
