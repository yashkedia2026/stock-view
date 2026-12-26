import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  Sun,
  TrendingUp,
} from "lucide-react";
import { Dialog } from "radix-ui";
import { useState } from "react";
import { supabase } from "../lib/account";
import styles from "./auth-screen.module.css";

const actions = {
  "Sign in": "Sign In",
  "Create account": "Sign Up",
  "Reset password": "Send reset link",
  "New password": "Save password",
};

type Mode = keyof typeof actions;

export default function AuthScreen({
  close,
  initialMode,
}: {
  close: () => void;
  initialMode: Mode;
}) {
  const [mode, setMode] = useState(initialMode);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem("sv-theme") === "light";
    } catch {
      return false;
    }
  });
  const recovery = mode === "New password";
  const reset = mode === "Reset password";

  function toggleTheme() {
    setLight(!light);
    try {
      localStorage.setItem("sv-theme", light ? "dark" : "light");
    } catch {
      // Keep the theme switch usable when browser storage is disabled.
    }
  }

  function switchMode(next: Mode) {
    setMode(next);
    setVisible(false);
    setMessage("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      if (mode === "Reset password") {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: location.origin,
        });
        if (error) throw error;
        setMessage("Check your inbox for the reset link.");
      } else if (mode === "New password") {
        const { error } = await supabase.auth.updateUser({ password });
        if (error) throw error;
        close();
      } else {
        const { data: result, error } =
          mode === "Create account"
            ? await supabase.auth.signUp({ email, password })
            : await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        if (result.session) close();
        else setMessage("Check your inbox to confirm your email.");
      }
    } catch (e) {
      setFailed(true);
      setMessage(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.screen} data-light={light}>
          <Dialog.Content
            className={styles.content}
            aria-describedby={undefined}
          >
            <Dialog.Close
              className={styles.back}
              aria-label={recovery ? "Close" : "Back to home"}
            >
              <ArrowLeft />
            </Dialog.Close>
            <button
              type="button"
              className={styles.theme}
              aria-label={
                light ? "Switch to dark mode" : "Switch to light mode"
              }
              onClick={toggleTheme}
            >
              {light ? <Moon /> : <Sun />}
            </button>
            <div className={styles.card}>
              <div className={styles.icon}>
                <TrendingUp aria-hidden="true" />
              </div>
              <Dialog.Title className={styles.title}>
                StockView<span className="sr-only"> · {mode}</span>
              </Dialog.Title>
              <p className={styles.subtitle}>
                Indian markets · Charts and options analytics
              </p>

              {reset || recovery ? (
                <h3 className={styles.heading}>
                  {reset ? "Reset password" : "Choose a new password"}
                </h3>
              ) : (
                <div
                  className={styles.tabs}
                  role="group"
                  aria-label="Account access"
                >
                  {(["Sign in", "Create account"] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      aria-pressed={mode === tab}
                      disabled={busy}
                      onClick={() => switchMode(tab)}
                    >
                      {actions[tab]}
                    </button>
                  ))}
                </div>
              )}

              <form className={styles.form} onSubmit={submit}>
                {!recovery && (
                  <div>
                    <label htmlFor="auth-email">Email address</label>
                    <div className={styles.field}>
                      <Mail aria-hidden="true" />
                      <input
                        id="auth-email"
                        name="email"
                        type="email"
                        placeholder="you@example.com"
                        required
                        autoComplete="email"
                      />
                    </div>
                  </div>
                )}
                {!reset && (
                  <div>
                    <label htmlFor="auth-password">
                      {recovery ? "New password" : "Password"}
                    </label>
                    <div className={styles.field}>
                      <Lock aria-hidden="true" />
                      <input
                        key={mode}
                        id="auth-password"
                        name="password"
                        minLength={8}
                        type={visible ? "text" : "password"}
                        placeholder={
                          mode === "Sign in"
                            ? "Enter your password"
                            : "At least 8 characters"
                        }
                        required
                        autoComplete={
                          mode === "Sign in"
                            ? "current-password"
                            : "new-password"
                        }
                      />
                      <button
                        type="button"
                        aria-label={visible ? "Hide password" : "Show password"}
                        onClick={() => setVisible(!visible)}
                      >
                        {visible ? <EyeOff /> : <Eye />}
                      </button>
                    </div>
                  </div>
                )}
                {mode === "Sign in" && (
                  <button
                    type="button"
                    className={styles.link}
                    disabled={busy}
                    onClick={() => switchMode("Reset password")}
                  >
                    Forgot password?
                  </button>
                )}
                {!supabase ? (
                  <p role="status">
                    Account access is currently unavailable. Please try again
                    later.
                  </p>
                ) : (
                  message && <p role={failed ? "alert" : "status"}>{message}</p>
                )}
                <button
                  type="submit"
                  className={styles.submit}
                  disabled={busy || !supabase}
                >
                  {busy ? "Please wait…" : actions[mode]}
                </button>
                {reset && (
                  <button
                    type="button"
                    className={styles.link}
                    disabled={busy}
                    onClick={() => switchMode("Sign in")}
                  >
                    Back to sign in
                  </button>
                )}
              </form>
            </div>
            <p className={styles.footer}>
              Your watchlist and chart settings sync across devices.
            </p>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
