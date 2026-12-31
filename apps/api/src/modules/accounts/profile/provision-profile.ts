import type { ConfirmedProfile, ProfileRepository } from "./profile.contract";

export async function provisionProfile(
  attributes: ConfirmedProfile,
  writer: Pick<ProfileRepository, "putIfAbsent">,
): Promise<void> {
  const { sub } = attributes;
  const email = attributes.email?.trim();
  const name = attributes.name?.trim();
  if (!sub || !email || !name) throw new Error("Incomplete confirmed profile");

  const now = new Date().toISOString();
  await writer.putIfAbsent({ sub, email, name, createdAt: now, updatedAt: now });
}
