import { Body, Controller, Header, HttpCode, Inject, Post } from "@nestjs/common";
import type { PasswordResetPort } from "./password-reset.contract";
import { ConfirmPasswordResetDto, RequestPasswordResetDto } from "./password-reset.dto";

export const PASSWORD_RESET_PORT = Symbol("PasswordResetPort");

@Controller("accounts/password-reset")
export class PasswordResetController {
  constructor(@Inject(PASSWORD_RESET_PORT) private readonly passwords: PasswordResetPort) {}

  @Post()
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  async request(@Body() { email }: RequestPasswordResetDto) {
    await this.passwords.requestPasswordReset(email);
    return { status: "accepted" } as const;
  }

  @Post("confirm")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  confirm(@Body() input: ConfirmPasswordResetDto): Promise<void> {
    return this.passwords.confirmPasswordReset(input);
  }
}
