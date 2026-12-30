export interface PasswordResetInput {
  email: string;
  code: string;
  password: string;
}

export interface PasswordResetPort {
  requestPasswordReset(email: string): Promise<void>;
  confirmPasswordReset(input: PasswordResetInput): Promise<void>;
}
