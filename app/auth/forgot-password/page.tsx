import Link from "next/link";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";

export default function ForgotPasswordPage() {
  return (
    <div className="page-shell py-16">
      <div className="mx-auto max-w-xl rounded-[2rem] border border-white/10 bg-card/80 p-8 md:p-12">
        <p className="text-sm uppercase tracking-[0.2em] text-lime-200">Reset access</p>
        <h1 className="mt-3 text-4xl font-black text-white">Forgot password?</h1>
        <p className="mt-3 text-gray-400">
          Enter the email address associated with your account. For privacy, the response will not reveal whether an account exists.
        </p>

        <div className="mt-8">
          <ForgotPasswordForm />
        </div>

        <div className="mt-5 text-center text-sm text-gray-400">
          Back to <Link href="/auth/login" className="text-lime-300 hover:text-lime-200">Login</Link>
        </div>
      </div>
    </div>
  );
}
