import Link from "next/link";
import { RegisterForm } from "@/components/auth/register-form";

export default function RegisterPage() {
  return (
    <div className="page-shell py-12">
      <div className="mx-auto max-w-2xl rounded-[2rem] border border-white/10 bg-card/80 p-8 md:p-12">
        <p className="text-sm uppercase tracking-[0.2em] text-lime-200">Join the community</p>
        <h1 className="mt-3 text-4xl font-black text-white">Create your NexaFilm account</h1>
        <p className="mt-3 text-gray-400">
          Sign up to personalize your video feed, follow channels, and manage your profile.
          Creator tools will open as the upload and safety foundations are completed.
        </p>
        <div className="mt-8"><RegisterForm /></div>
        <div className="mt-5 text-center text-sm text-gray-400">
          Already have an account? <Link href="/auth/login" className="text-lime-200 hover:text-lime-100">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
