export interface RegistrationInput {
  name: string;
  email: string;
  password: string;
}

export interface SignUpPort {
  signUp(input: RegistrationInput): Promise<void>;
}
