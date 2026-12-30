import { IsString, Matches, MaxLength } from "class-validator";

export class SessionRefreshDto {
  @IsString()
  @Matches(/^\S+$/u)
  @MaxLength(8192)
  refreshToken!: string;
}
