import { DefaultSession } from "next-auth";
import { Permissions } from "@archmage/shared";

declare module "next-auth" {
  interface Session {
    user?: {
      id: string;
      userType: number;
      userLocationId?: string | null;
      locationCode?: string | null;
      permissions?: Permissions | null;
    } & DefaultSession["user"];
    /** Set when this JWT was superseded by a newer login elsewhere. */
    error?: "SessionInvalidated";
  }

  interface User {
    id: string;
    userType: number;
    userLocationId?: string | null;
    locationCode?: string | null;
    permissions?: Permissions | null;
    sessionVersion?: number;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    userType: number;
    userLocationId?: string | null;
    locationCode?: string | null;
    permissions?: Permissions | null;
    sessionVersion?: number;
    error?: "SessionInvalidated";
  }
}
