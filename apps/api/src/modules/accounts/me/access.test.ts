import { ForbiddenException, UnauthorizedException } from "@nestjs/common";
import { expect, test } from "vitest";
import { accessIdentity, authorizeAdmin, requireIdentity } from "./access";

const claims = { token_use: "access", sub: "own-sub" };

test.each([
  undefined,
  { sub: "own-sub" },
  { ...claims, token_use: "id" },
  { ...claims, sub: undefined },
  { ...claims, sub: "" },
  { ...claims, sub: " bad-sub " },
  { ...claims, sub: 123 },
])("rejects missing/invalid access identity (%j)", input => {
  const identity = accessIdentity(input);
  expect(identity).toEqual({ role: "guest" });
  expect(() => requireIdentity(identity)).toThrow(UnauthorizedException);
  expect(() => authorizeAdmin(identity)).toThrow(UnauthorizedException);
});

test.each([
  undefined, [], ["Admin"], ["not-admin"], 42, "admin", "[admin", "[not-admin]", "[admin,other]", "[other,admin]",
].map(groups => ({ groups })))("does not grant admin to non-members (%j)", ({ groups }) => {
  const identity = accessIdentity({ ...claims, role: "admin", "cognito:groups": groups });
  expect(requireIdentity(identity)).toEqual({ role: "buyer", sub: "own-sub" });
  expect(() => authorizeAdmin(identity)).toThrow(ForbiddenException);
});

test.each([[["admin"]], [["buyer", "admin"]], ["[admin]"], ["[buyer, admin]"]])(
  "permits exact admin group membership (%j)", groups => {
    const identity = accessIdentity({ ...claims, "cognito:groups": groups });
    expect(requireIdentity(identity)).toEqual({ role: "admin", sub: "own-sub" });
    expect(() => authorizeAdmin(identity)).not.toThrow();
  },
);
