import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import PasswordInput from "../components/PasswordInput";
import { useAuth } from "../context/AuthContext";

interface FormErrors {
  mobileNumber?: string;
  password?: string;
}

function isValidMobile(raw: string): boolean {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  const digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  return /^\d{10,15}$/.test(digits);
}

function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  const justRegistered = Boolean(
    (location.state as { registered?: boolean } | null)?.registered
  );

  const [mobileNumber, setMobileNumber] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validate = (): FormErrors => {
    const next: FormErrors = {};

    if (!mobileNumber.trim()) {
      next.mobileNumber = "Enter your mobile number.";
    } else if (!isValidMobile(mobileNumber)) {
      next.mobileNumber = "Enter a valid mobile number (10 to 15 digits).";
    }

    if (!password) {
      next.password = "Enter your password.";
    }

    return next;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    setServerError(null);
    const validationErrors = validate();
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      await login({
        mobile_number: mobileNumber.trim(),
        password,
      });

      setPassword("");
      navigate("/app", { replace: true });
    } catch (error) {
      setServerError(
        error instanceof Error
          ? error.message
          : "Invalid mobile number or password."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-stone-50 text-slate-900">
      <header className="border-b border-stone-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            to="/"
            className="text-lg font-semibold tracking-tight text-slate-900"
          >
            Lingua<span className="text-teal-700">Call</span>
          </Link>
          <Link
            to="/signup"
            className="text-sm font-medium text-teal-700 hover:underline"
          >
            Create account
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12 sm:px-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Log in
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Sign in with your mobile number to continue to LinguaCall.
          </p>

          {justRegistered && (
            <div
              role="status"
              className="mt-4 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-sm text-teal-900"
            >
              Account created. Log in with your mobile number and password.
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              {serverError}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-mobile"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Mobile number
              </label>
              <input
                id="login-mobile"
                type="tel"
                autoComplete="tel"
                value={mobileNumber}
                disabled={isSubmitting}
                onChange={(e) => setMobileNumber(e.target.value)}
                aria-invalid={Boolean(errors.mobileNumber)}
                aria-describedby={
                  errors.mobileNumber ? "login-mobile-error" : undefined
                }
                placeholder="e.g. 9876543210 or +919876543210"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
              />
              {errors.mobileNumber && (
                <p
                  id="login-mobile-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.mobileNumber}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                value={password}
                disabled={isSubmitting}
                onChange={setPassword}
                hasError={Boolean(errors.password)}
                describedBy={
                  errors.password ? "login-password-error" : undefined
                }
                placeholder="Enter your password"
              />
              {errors.password && (
                <p
                  id="login-password-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.password}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "Signing in…" : "Log in"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            New to LinguaCall?{" "}
            <Link
              to="/signup"
              className="font-medium text-teal-700 hover:underline"
            >
              Sign up
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default LoginPage;
