import { expect, test, vi } from "vitest";
import { createApp } from "../../../app";

test("GET /v1/me rejects a request without trusted Gateway claims before reading storage", async ({ onTestFinished }) => {
  const getOwnProfile = vi.fn();
  const app = await createApp({ signUp: vi.fn() }, { confirm: vi.fn(), resend: vi.fn() }, { getOwnProfile });
  onTestFinished(() => app.close());
  await app.listen(0, "127.0.0.1");

  const response = await fetch((await app.getUrl()) + "/v1/me?sub=other-buyer", {
    headers: { authorization: "Bearer test-token", "x-sub": "other-buyer" },
  });

  expect(response.status).toBe(401);
  expect(await response.json()).toMatchObject({ code: "UNAUTHORIZED", status: 401 });
  expect(getOwnProfile).not.toHaveBeenCalled();
});
