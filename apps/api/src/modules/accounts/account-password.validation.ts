import { applyDecorators } from "@nestjs/common";
import { IsString, Matches, MaxLength, MinLength } from "class-validator";

// Keep in sync with the Cognito pool's password policy.
export function AccountPassword() {
  return applyDecorators(
    IsString(),
    MinLength(12),
    MaxLength(256),
    Matches(/[a-z]/),
    Matches(/[A-Z]/),
    Matches(/[0-9]/),
    Matches(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/),
    Matches(/^\S(?:[\s\S]*\S)?$/u),
  );
}
