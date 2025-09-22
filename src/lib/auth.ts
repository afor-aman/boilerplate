import { betterAuth } from "better-auth";
import { jwt } from "better-auth/plugins";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db } from "@/db/drizzle";
import { nextCookies } from "better-auth/next-js";
import { schema } from "@/db/schema";

export const auth = betterAuth({
    rateLimit: {
        enabled: true,
        window: 100, // time window in seconds
        max: 1, // max requests in the window
        storage: "database",
        modelName: "rateLimit", //optional by default "rateLimit" is used
        customRules: {
            "/get-session": false,
            "/sign-in/email": {
                window: 100,
                max: 1,
            },
            "/sign-up/email": {
                window: 100,
                max: 1,
            },
            
        }
    },
    emailAndPassword: {    
        enabled: true,
        autoSignIn: false
    },
    database: drizzleAdapter(db, {
        provider: "pg",
        schema: schema,
    }),
    plugins: [jwt(), nextCookies()],
});