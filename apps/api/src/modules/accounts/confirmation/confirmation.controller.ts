import { Body, Controller, Header, HttpCode, Post } from "@nestjs/common";
import { ConfirmAccountDto, ResendConfirmationDto } from "./confirmation.dto";
import { ConfirmationService } from "./confirmation.service";

@Controller("accounts")
export class ConfirmationController {
  constructor(private readonly service: ConfirmationService) {}

  @Post("confirm")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  confirm(@Body() input: ConfirmAccountDto): Promise<void> {
    return this.service.confirm(input);
  }

  @Post("resend-confirmation")
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  resend(@Body() input: ResendConfirmationDto) {
    return this.service.resend(input.email);
  }
}
