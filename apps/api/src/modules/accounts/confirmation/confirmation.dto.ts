import { IsEmail, IsString, Matches, MaxLength } from "class-validator";
import type { ConfirmationInput } from "./confirmation.contract";

export class ResendConfirmationDto {
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ConfirmAccountDto extends ResendConfirmationDto implements ConfirmationInput {
  @IsString()
  @MaxLength(2048)
  @Matches(/^\S+$/u)
  code!: string;
}
