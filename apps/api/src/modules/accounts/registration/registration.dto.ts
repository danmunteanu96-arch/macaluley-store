import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { RegistrationInput } from './registration.contract';

export class RegistrationDto implements RegistrationInput {
  @IsString()
  @Matches(/\S/u)
  @MaxLength(128)
  name!: string;

  @IsString()
  @IsEmail()
  @MaxLength(254)
  email!: string;

  // Keep in sync with the Cognito pool's password policy.
  @IsString()
  @MinLength(12)
  @MaxLength(256)
  @Matches(/[a-z]/)
  @Matches(/[A-Z]/)
  @Matches(/[0-9]/)
  @Matches(/[\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/)
  @Matches(/^\S(?:[\s\S]*\S)?$/u)
  password!: string;
}
