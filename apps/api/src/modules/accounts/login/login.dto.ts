import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import type { LoginInput } from "./login.contract";

export class LoginDto implements LoginInput {
  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(256)
  password!: string;
}
