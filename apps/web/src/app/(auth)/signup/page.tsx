import { AuthScreen } from "@/components/AuthScreen";

export const metadata = { title: "Create account · ditto" };

export default function SignupPage() {
  return <AuthScreen mode="signup" />;
}
