import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import { AccountPassword } from '../account-password.validation';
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

  @AccountPassword()
  password!: string;
}
