export interface LoginInput {
  email: string;
  password: string;
}

export interface LoginTokens {
  accessToken: string;
  idToken: string;
  refreshToken: string;
}

export interface LoginPort {
  login(input: LoginInput): Promise<LoginTokens>;
}
