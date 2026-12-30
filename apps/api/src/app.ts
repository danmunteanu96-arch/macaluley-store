import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { Module, ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import type { NextFunction, Request, Response } from "express";
import { ProblemFilter } from "./http/problem.filter";
import { RegistrationController } from "./modules/accounts/registration.controller";
import type { SignUpPort } from "./modules/accounts/registration.contract";
import { RegistrationService } from "./modules/accounts/registration.service";

export async function createApp(signUp: SignUpPort): Promise<NestExpressApplication> {
  @Module({
    controllers: [RegistrationController],
    providers: [{ provide: RegistrationService, useValue: new RegistrationService(signUp) }],
  })
  class ApiModule {}

  const app = await NestFactory.create<NestExpressApplication>(ApiModule, {
    logger: false,
    abortOnError: false,
  });
  app.setGlobalPrefix("v1");
  app.disable("x-powered-by");
  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = randomUUID();
    const started = performance.now();
    res.locals.requestId = requestId;
    res.set("X-Request-Id", requestId);
    res.once("finish", () => {
      const route: unknown = req.route?.path;
      const operation = typeof route === "string" ? route : "unmatched";
      console.log(
        JSON.stringify({
          environment: process.env.STORE_ENV ?? "local",
          operation,
          requestId,
          durationMs: Math.round(performance.now() - started),
          status: res.statusCode,
          result: res.statusCode < 400 ? "accepted" : "error",
        }),
      );
    });
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      disableErrorMessages: true,
    }),
  );
  app.useGlobalFilters(new ProblemFilter());
  return app;
}
