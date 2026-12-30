import { Body, Controller, Header, HttpCode, Inject, Post } from "@nestjs/common";
import type { LoginPort, LoginTokens } from "./login.contract";
import { LoginDto } from "./login.dto";

export const LOGIN_PORT = Symbol("LoginPort");

@Controller("accounts")
export class LoginController {
  constructor(@Inject(LOGIN_PORT) private readonly loginPort: LoginPort) {}

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  login(@Body() input: LoginDto): Promise<LoginTokens> {
    return this.loginPort.login(input);
  }
}
