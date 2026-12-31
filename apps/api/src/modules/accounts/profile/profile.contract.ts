export interface ConfirmedProfile {
  sub: string;
  email: string;
  name: string;
}

export interface AccountProfile extends ConfirmedProfile {
  createdAt: string;
  updatedAt: string;
}

export interface ProfileRepository {
  putIfAbsent(profile: AccountProfile): Promise<void>;
  findBySub(sub: string): Promise<AccountProfile | undefined>;
}
