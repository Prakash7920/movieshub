import { z } from "zod";

const nodeEnv = process.env.NODE_ENV ?? "development";
const isProduction = nodeEnv === "production";

const schema = z.object({
  DATABASE_URL: z.string().min(1).optional(),
  DIRECT_URL: z.string().min(1).optional(),
  NEXTAUTH_SECRET: z.string().min(32).optional(),
  NEXTAUTH_URL: z.string().url().optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().optional(),
  RATE_LIMIT_SECRET: z.string().min(32).optional(),
  CRON_SECRET: z.string().min(32).optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  REQUIRE_EMAIL_VERIFICATION: z.enum(["true", "false", ""]).optional().transform((value) => value === "true"),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  throw new Error(
    `Invalid server environment configuration: ${parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "value"}: ${issue.message}`)
      .join(", ")}`,
  );
}

if (isProduction) {
  for (const key of ["DATABASE_URL", "DIRECT_URL", "NEXTAUTH_SECRET", "NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"] as const) {
    if (!parsed.data[key]) throw new Error(`Missing required production environment variable: ${key}`);
  }
  for (const key of ["NEXTAUTH_URL", "NEXT_PUBLIC_APP_URL"] as const) {
    if (parsed.data[key] && !parsed.data[key]!.startsWith("https://")) {
      throw new Error(`${key} must use HTTPS in production.`);
    }
  }
}

export const env = {
  ...parsed.data,
  NODE_ENV: nodeEnv,
  NEXTAUTH_URL: parsed.data.NEXTAUTH_URL ?? "http://localhost:3000",
  NEXT_PUBLIC_APP_URL: parsed.data.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
};
export const isProductionEnv = isProduction;
export default env;
