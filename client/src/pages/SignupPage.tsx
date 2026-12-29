import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import LanguageSearchSelect from "../components/LanguageSearchSelect";
import PasswordInput from "../components/PasswordInput";
import { useLanguageCatalog } from "../config/languages";
import { useAuth } from "../context/AuthContext";

interface FormErrors {
  name?: string;
  mobileNumber?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

function isValidMobile(raw: string): boolean {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  const digits = cleaned.startsWith("+") ? cleaned.slice(1) : cleaned;
  return /^\d{10,15}$/.test(digits);
}

function SignupPage() {
  const navigate = useNavigate();
  const { signup } = useAuth();
  const languages = useLanguageCatalog();

  const [name, setName] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [preferredLanguage, setPreferredLanguage] = useState("en-IN");

  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      next.name = "Enter your full name.";
    } else if (trimmedName.length < 2) {
      next.name = "Name must be at least 2 characters.";
    }

    if (!mobileNumber.trim()) {
      next.mobileNumber = "Enter your mobile number.";
    } else if (!isValidMobile(mobileNumber)) {
      next.mobileNumber = "Enter a valid mobile number (10 to 15 digits).";
    }

    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      next.email = "Enter a valid email address or leave it blank.";
    }

    if (!password) {
      next.password = "Create a password.";
    } else if (password.length < 8) {
      next.password = "Password must be at least 8 characters.";
    } else if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      next.password = "Password must include at least one letter and one number.";
    }

    if (!confirmPassword) {
      next.confirmPassword = "Confirm your password.";
    } else if (password !== confirmPassword) {
      next.confirmPassword = "Passwords do not match.";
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
      await signup({
        name: name.trim(),
        mobile_number: mobileNumber.trim(),
        email: email.trim() || null,
        password,
        preferred_language: preferredLanguage,
      });

      setPassword("");
      setConfirmPassword("");
      navigate("/login", {
        replace: true,
        state: { registered: true },
      });
    } catch (error) {
      setServerError(
        error instanceof Error
          ? error.message
          : "Could not create your account. Please try again."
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
            to="/login"
            className="text-sm font-medium text-teal-700 hover:underline"
          >
            Log in
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        <div className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm sm:p-8">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Create your account
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Sign up with your mobile number. Email is optional, and OTP
            verification will be added later.
          </p>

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
                htmlFor="signup-name"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Full name
              </label>
              <input
                id="signup-name"
                type="text"
                autoComplete="name"
                value={name}
                disabled={isSubmitting}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "signup-name-error" : undefined}
                placeholder="Your full name"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
              />
              {errors.name && (
                <p id="signup-name-error" className="mt-1.5 text-xs text-red-700">
                  {errors.name}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="signup-mobile"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Mobile number
              </label>
              <input
                id="signup-mobile"
                type="tel"
                autoComplete="tel"
                value={mobileNumber}
                disabled={isSubmitting}
                onChange={(e) => setMobileNumber(e.target.value)}
                aria-invalid={Boolean(errors.mobileNumber)}
                aria-describedby={
                  errors.mobileNumber ? "signup-mobile-error" : undefined
                }
                placeholder="e.g. 9876543210 or +919876543210"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
              />
              {errors.mobileNumber && (
                <p
                  id="signup-mobile-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.mobileNumber}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="signup-email"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Email <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <input
                id="signup-email"
                type="email"
                autoComplete="email"
                value={email}
                disabled={isSubmitting}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? "signup-email-error" : undefined}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-stone-300 bg-stone-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 disabled:opacity-60"
              />
              {errors.email && (
                <p id="signup-email-error" className="mt-1.5 text-xs text-red-700">
                  {errors.email}
                </p>
              )}
            </div>

            <LanguageSearchSelect
              id="signup-language"
              label="Preferred language"
              value={preferredLanguage}
              languages={languages}
              disabled={isSubmitting}
              onChange={setPreferredLanguage}
            />

            <div>
              <label
                htmlFor="signup-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <PasswordInput
                id="signup-password"
                autoComplete="new-password"
                value={password}
                disabled={isSubmitting}
                onChange={setPassword}
                hasError={Boolean(errors.password)}
                describedBy={
                  errors.password ? "signup-password-error" : undefined
                }
                placeholder="Min 8 chars, letter & number"
              />
              {errors.password && (
                <p
                  id="signup-password-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.password}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="signup-confirm-password"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Confirm password
              </label>
              <PasswordInput
                id="signup-confirm-password"
                autoComplete="new-password"
                value={confirmPassword}
                disabled={isSubmitting}
                onChange={setConfirmPassword}
                hasError={Boolean(errors.confirmPassword)}
                describedBy={
                  errors.confirmPassword
                    ? "signup-confirm-password-error"
                    : undefined
                }
                placeholder="Re-enter your password"
              />
              {errors.confirmPassword && (
                <p
                  id="signup-confirm-password-error"
                  className="mt-1.5 text-xs text-red-700"
                >
                  {errors.confirmPassword}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 w-full rounded-xl bg-teal-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting ? "Creating account…" : "Create account"}
            </button>
          </form>

          <p className="mt-5 text-center text-sm text-slate-600">
            Already have an account?{" "}
            <Link
              to="/login"
              className="font-medium text-teal-700 hover:underline"
            >
              Log in
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default SignupPage;
