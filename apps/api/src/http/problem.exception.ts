import { HttpException } from "@nestjs/common";

/** An HTTP error whose code and title are safe to return to the client. */
export class ProblemException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    readonly title: string,
  ) {
    super(title, status);
  }
}
