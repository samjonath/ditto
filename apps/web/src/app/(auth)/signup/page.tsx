import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Create account · ditto" };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
