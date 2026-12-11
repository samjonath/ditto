import { AuthScreen } from "@/components/AuthScreen";

export const metadata = { title: "Sign in · ditto" };

export default function LoginPage() {
  return <AuthScreen mode="login" />;
}
