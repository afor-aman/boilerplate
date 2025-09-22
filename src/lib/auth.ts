import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@/db/drizzle";
import { nextCookies } from "better-auth/next-js";

export const auth = betterAuth({
    emailAndPassword: {    
        enabled: true
    },
    database: drizzleAdapter(db, {
        provider: "pg",
    }),
    plugins: [jwt(), nextCookies()],
});