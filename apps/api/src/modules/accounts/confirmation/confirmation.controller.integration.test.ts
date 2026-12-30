import { expect, test, vi } from "vitest";
import { createApp } from "../../../app";
import { ConfirmationError } from "../../../common/errors/accounts/confirmation.errors";

test("Nest validates confirmation input and returns safe confirmation and resend results", async ({ onTestFinished }) => {
  const confirm = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new ConfirmationError("invalid_code"))
    .mockRejectedValueOnce(new ConfirmationError("expired_code"));
  const resend = vi.fn()
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new ConfirmationError("rate_limited"));

  const app = await createApp({
    signUp: vi.fn(), confirm, resend, login: vi.fn(), refresh: vi.fn(), logout: vi.fn(),
    requestPasswordReset: vi.fn(), confirmPasswordReset: vi.fn(),
  });
  onTestFinished(() => app.close());
  await app.listen(0, "127.0.0.1");
  const base = (await app.getUrl()) + "/v1/accounts";
  const post = (path: string, body: unknown) => fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  const email = "ANA@example.com";
  const invalid = await post("/confirm", { email, code: 123456 });
  expect(invalid.status).toBe(400);
  expect(confirm).not.toHaveBeenCalled();
  const badResend = await post("/resend-confirmation", { email, code: "001234" });
  expect(badResend.status).toBe(400);
  expect(resend).not.toHaveBeenCalled();

  const valid = await post("/confirm", { email, code: "001234" });
  expect(valid.status).toBe(204);
  expect(await valid.text()).toBe("");
  expect(confirm).toHaveBeenCalledExactlyOnceWith({ email: "ana@example.com", code: "001234" });

  const wrong = await post("/confirm", { email: "other@example.com", code: "001234" });
  expect(wrong.status).toBe(400);
  expect(wrong.headers.get("content-type")).toMatch(/^application\/problem\+json\b/);
  expect(await wrong.json()).toEqual({
    status: 400, title: "Invalid confirmation code", code: "INVALID_CONFIRMATION_CODE",
    requestId: wrong.headers.get("x-request-id"),
  });
  const expired = await post("/confirm", { email, code: "001234" });
  expect(expired.status).toBe(400);
  expect(await expired.json()).toMatchObject({ code: "EXPIRED_CONFIRMATION_CODE" });

  for (const target of [email, "unknown@example.com"]) {
    const response = await post("/resend-confirmation", { email: target });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "accepted" });
  }
  const limited = await post("/resend-confirmation", { email });
  expect(limited.status).toBe(429);
  expect(await limited.json()).toMatchObject({ code: "RATE_LIMITED" });
});
