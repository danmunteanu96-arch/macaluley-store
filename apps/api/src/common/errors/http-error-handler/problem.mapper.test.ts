import { BadRequestException, HttpException } from "@nestjs/common";
import { expect, test } from "vitest";
import { ConfirmationError } from "../accounts/confirmation.errors";
import {
  RegistrationPasswordRejected,
  RegistrationRateLimited,
  RegistrationUnavailable,
} from "../accounts/registration.errors";
import { describeProblem } from "./problem.mapper";

test.each([
  [new RegistrationPasswordRejected(), 400, "INVALID_REQUEST"],
  [new RegistrationRateLimited(), 429, "RATE_LIMITED"],
  [new RegistrationUnavailable(), 503, "SERVICE_UNAVAILABLE"],
  [new ConfirmationError("invalid_code"), 400, "INVALID_CONFIRMATION_CODE"],
  [new ConfirmationError("expired_code"), 400, "EXPIRED_CONFIRMATION_CODE"],
  [new ConfirmationError("rate_limited"), 429, "RATE_LIMITED"],
  [new ConfirmationError("unavailable"), 503, "SERVICE_UNAVAILABLE"],
  [new Error("private upstream detail"), 500, "INTERNAL_ERROR"],
  [new BadRequestException("private validation detail"), 400, "INVALID_REQUEST"],
  [new HttpException("private detail", 418), 418, "INTERNAL_ERROR"],
])("maps %s to the public problem %s / %s", (error, status, code) => {
  const problem = describeProblem(error);

  expect(problem).toMatchObject({ status, code });
  expect(problem.title).not.toContain("private");
});
