import { Controller, Get, Header, Headers } from "@nestjs/common";
import { readProfileIdentity } from "./profile-identity";
import { ProfileService } from "./profile.service";

@Controller("me")
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  getOwnProfile(@Headers("authorization") authorization: string | undefined) {
    return this.profiles.getOwnProfile(readProfileIdentity(authorization));
  }
}
