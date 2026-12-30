import { IsEmail, IsString, Matches, MaxLength } from "class-validator";
import { AccountPassword } from "../account-password.validation";
import type { PasswordResetInput } from "./password-reset.contract";

export class RequestPasswordResetDto {
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ConfirmPasswordResetDto extends RequestPasswordResetDto implements PasswordResetInput {
  @IsString()
  @MaxLength(2048)
  @Matches(/^\S+$/u)
  code!: string;

  @AccountPassword()
  password!: string;
}
