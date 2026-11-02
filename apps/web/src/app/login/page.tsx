import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Connexion" };

export default function LoginPage() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">hapaxio</h1>
          <p className="text-sm text-muted-foreground">Entre ton code pour ouvrir le dashboard.</p>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
