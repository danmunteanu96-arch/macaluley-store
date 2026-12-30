import { Controller, Header, Headers, HttpCode, Inject, Post } from "@nestjs/common";
import { LogoutError } from "../../../common/errors/accounts/logout.errors";
import type { LogoutPort } from "./logout.contract";

export const LOGOUT_PORT = Symbol("LogoutPort");

@Controller("accounts")
export class LogoutController {
  constructor(@Inject(LOGOUT_PORT) private readonly sessions: LogoutPort) {}

  @Post("logout")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  logout(@Headers("authorization") authorization: string | undefined): Promise<void> {
    const accessToken = /^Bearer +([A-Za-z0-9._~+/-]+=*)$/i.exec(authorization ?? "")?.[1];
    if (!accessToken) throw new LogoutError("rejected");
    return this.sessions.logout(accessToken);
  }
}
