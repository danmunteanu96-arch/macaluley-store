export interface Profile {
  readonly sub: string;
  readonly name: string;
}

export interface ProfileWriter {
  putIfAbsent(profile: Profile): Promise<void>;
}

export interface ProfileRepository extends ProfileWriter {
  get(sub: string): Promise<Profile | undefined>;
}

export interface ProfileIdentity {
  readonly sub: string;
  readonly accessToken: string;
}

export interface CurrentCognitoUser {
  getCurrentUser(accessToken: string): Promise<Profile>;
}
