"use client";
import { useState } from "react";
import { BookOpen, Mail } from "lucide-react";
import { APP_NAME, APP_TAGLINE } from "@/lib/config";
import { supabase } from "@/lib/supabase/client";
import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Input";

export function SignIn() {
  const [mode, setMode] = useState<"signin" | "signup" | "magic">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const sb = supabase();
    if (!sb) return;
    setBusy(true);
    setMessage(null);
    try {
      if (mode === "magic") {
        const { error } = await sb.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        setMessage({ tone: "ok", text: "Check your inbox for a sign-in link." });
      } else if (mode === "signup") {
        const { data, error } = await sb.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) setMessage({ tone: "ok", text: "Almost there. Confirm your email, then sign in." });
      } else {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
    } catch (err) {
      setMessage({ tone: "err", text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-6 py-12">
      <div className="animate-fade-up w-full max-w-sm">
        <div className="mb-10 text-center">
          <div className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-accent text-accent-ink shadow-card">
            <BookOpen size={26} />
          </div>
          <h1 className="font-serif text-4xl font-medium tracking-tight">{APP_NAME}</h1>
          <p className="mt-2 text-ink-2">{APP_TAGLINE}</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <Field label="Email">
            <Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          {mode !== "magic" && (
            <Field label="Password">
              <Input
                type="password"
                required
                minLength={8}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          {message && (
            <p className={message.tone === "ok" ? "text-sm text-ink-2" : "text-sm text-danger"} role="status">
              {message.text}
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={busy}>
            {mode === "signin" ? "Sign in" : mode === "signup" ? "Create account" : "Email me a link"}
          </Button>
        </form>
        <div className="mt-6 flex flex-col items-center gap-2 text-sm text-ink-2">
          {mode !== "magic" ? (
            <button className="flex items-center gap-1.5 hover:text-ink" onClick={() => setMode("magic")}>
              <Mail size={14} /> Sign in with an email link instead
            </button>
          ) : (
            <button className="hover:text-ink" onClick={() => setMode("signin")}>
              Use a password instead
            </button>
          )}
          <button className="hover:text-ink" onClick={() => setMode(mode === "signup" ? "signin" : "signup")}>
            {mode === "signup" ? "I already have an account" : "New here? Create an account"}
          </button>
        </div>
      </div>
    </div>
  );
}
