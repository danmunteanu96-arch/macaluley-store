import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from "@nestjs/common";
import type { Response } from "express";
import {
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "../modules/accounts/registration/registration.errors";
import { ProblemException } from "./problem.exception";

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const status =
      error instanceof HttpException
        ? error.getStatus()
        : error instanceof RegistrationPasswordRejected
          ? 400
          : error instanceof RegistrationRateLimited
            ? 429
            : error instanceof RegistrationUnavailable
              ? 503
              : 500;
    const problems: Record<number, [string, string]> = {
      400: ["INVALID_REQUEST", "Invalid request"],
      404: ["NOT_FOUND", "Not found"],
      413: ["PAYLOAD_TOO_LARGE", "Payload too large"],
      429: ["RATE_LIMITED", "Too many requests"],
      503: ["SERVICE_UNAVAILABLE", "Registration temporarily unavailable"],
    };
    const [code, title] = error instanceof ProblemException
      ? [error.code, error.title]
      : problems[status] ?? ["INTERNAL_ERROR", "Internal server error"];
    res
      .status(status)
      .set("Cache-Control", "no-store")
      .type("application/problem+json")
      .send({ status, title, code, requestId: res.locals.requestId });
  }
}
