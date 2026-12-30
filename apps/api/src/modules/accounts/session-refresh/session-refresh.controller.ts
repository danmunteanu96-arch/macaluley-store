import { Body, Controller, Header, HttpCode, Inject, Post } from "@nestjs/common";
import type { RefreshedTokens, SessionRefreshPort } from "./session-refresh.contract";
import { SessionRefreshDto } from "./session-refresh.dto";

export const SESSION_REFRESH_PORT = Symbol("SessionRefreshPort");

@Controller("accounts")
export class SessionRefreshController {
  constructor(@Inject(SESSION_REFRESH_PORT) private readonly sessions: SessionRefreshPort) {}

  @Post("refresh")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  refresh(@Body() input: SessionRefreshDto): Promise<RefreshedTokens> {
    return this.sessions.refresh(input.refreshToken);
  }
}
