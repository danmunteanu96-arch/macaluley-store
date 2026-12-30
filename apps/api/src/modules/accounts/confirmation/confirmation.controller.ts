import { Body, Controller, Header, HttpCode, Post } from "@nestjs/common";
import { ProblemException } from "../../../http/problem.exception";
import { ConfirmAccountDto, ResendConfirmationDto } from "./confirmation.dto";
import { ConfirmationError, type ConfirmationFailure } from "./confirmation.errors";
import { ConfirmationService } from "./confirmation.service";

const problems = {
  invalid_code: [400, "INVALID_CONFIRMATION_CODE", "Invalid confirmation code"],
  expired_code: [400, "EXPIRED_CONFIRMATION_CODE", "Confirmation code expired"],
  rate_limited: [429, "RATE_LIMITED", "Too many requests"],
  unavailable: [503, "SERVICE_UNAVAILABLE", "Account confirmation temporarily unavailable"],
} as const satisfies Record<Exclude<ConfirmationFailure, "resend_not_available">, readonly [number, string, string]>;

function toHttpError(error: unknown): never {
  if (!(error instanceof ConfirmationError) || error.reason === "resend_not_available") throw error;
  const [status, code, title] = problems[error.reason];
  throw new ProblemException(status, code, title);
}

@Controller("accounts")
export class ConfirmationController {
  constructor(private readonly service: ConfirmationService) {}

  @Post("confirm")
  @HttpCode(204)
  @Header("Cache-Control", "no-store")
  confirm(@Body() input: ConfirmAccountDto): Promise<void> {
    return this.service.confirm(input).catch(toHttpError);
  }

  @Post("resend-confirmation")
  @HttpCode(202)
  @Header("Cache-Control", "no-store")
  resend(@Body() input: ResendConfirmationDto) {
    return this.service.resend(input.email).catch(toHttpError);
  }
}
