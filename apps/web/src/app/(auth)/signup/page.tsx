import { AuthForm } from "@/components/AuthForm";

export const metadata = { title: "Create account · Docket" };

export default function SignupPage() {
  return <AuthForm mode="signup" />;
}
