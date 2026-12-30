import { ArgumentsHost, Catch, ExceptionFilter } from "@nestjs/common";
import type { Response } from "express";
import { describeProblem } from "./problem.mapper";

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, code, title } = describeProblem(error);
    res
      .status(status)
      .set("Cache-Control", "no-store")
      .type("application/problem+json")
      .send({ status, title, code, requestId: res.locals.requestId });
  }
}
