export interface RefreshedTokens {
  accessToken: string;
  idToken: string;
}

export interface SessionRefreshPort {
  refresh(refreshToken: string): Promise<RefreshedTokens>;
}
