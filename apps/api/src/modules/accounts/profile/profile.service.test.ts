import { expect, test, vi } from "vitest";
import { ProfileService } from "./profile.service";

const identity = { sub: "buyer-1", accessToken: "access-token" };
const profile = { sub: "buyer-1", name: "Ana" };

test("reads only the caller's profile and does not call Cognito on a hit", async () => {
  const get = vi.fn().mockResolvedValue(profile);
  const putIfAbsent = vi.fn();
  const getCurrentUser = vi.fn();
  const service = new ProfileService({ get, putIfAbsent }, { getCurrentUser });

  await expect(service.getOwnProfile(identity)).resolves.toEqual(profile);
  expect(get).toHaveBeenCalledExactlyOnceWith(identity.sub);
  expect(getCurrentUser).not.toHaveBeenCalled();
  expect(putIfAbsent).not.toHaveBeenCalled();
});

test("repairs a missing profile, then reads the row that actually won the write", async () => {
  const get = vi.fn().mockResolvedValueOnce(undefined).mockResolvedValueOnce({ ...profile, name: "Stored name" });
  const putIfAbsent = vi.fn();
  const getCurrentUser = vi.fn().mockResolvedValue({ ...profile, name: "  Ana  " });
  const service = new ProfileService({ get, putIfAbsent }, { getCurrentUser });

  await expect(service.getOwnProfile(identity)).resolves.toEqual({ ...profile, name: "Stored name" });
  expect(getCurrentUser).toHaveBeenCalledExactlyOnceWith(identity.accessToken);
  expect(putIfAbsent).toHaveBeenCalledExactlyOnceWith(profile);
  expect(get.mock.calls).toEqual([[identity.sub], [identity.sub]]);
});

test("never writes or returns a Cognito record for a different subject", async () => {
  const get = vi.fn().mockResolvedValue(undefined);
  const putIfAbsent = vi.fn();
  const getCurrentUser = vi.fn().mockResolvedValue({ sub: "buyer-2", name: "Other buyer" });
  const service = new ProfileService({ get, putIfAbsent }, { getCurrentUser });

  await expect(service.getOwnProfile(identity)).rejects.toMatchObject({ name: "ProfileIdentityRejected" });
  expect(putIfAbsent).not.toHaveBeenCalled();
  expect(get).toHaveBeenCalledExactlyOnceWith(identity.sub);
});
