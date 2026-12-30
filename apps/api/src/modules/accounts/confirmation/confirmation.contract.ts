export interface ConfirmationInput {
  email: string;
  code: string;
}

export interface ConfirmationPort {
  confirm(input: ConfirmationInput): Promise<void>;
  resend(email: string): Promise<void>;
}
