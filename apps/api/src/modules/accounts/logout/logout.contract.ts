export interface LogoutPort {
  logout(accessToken: string): Promise<void>;
}
