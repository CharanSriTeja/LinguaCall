import { Link } from "react-router-dom";
import { SUPPORTED_LANGUAGES } from "../config/languages";

const STEPS = [
  {
    number: "01",
    title: "Speak",
    description:
      "Choose your languages, tap the microphone button, and speak a sentence.",
  },
  {
    number: "02",
    title: "Translate",
    description:
      "Your speech is transcribed in real time and translated into your target language.",
  },
  {
    number: "03",
    title: "Listen",
    description:
      "Hear the translated audio right away and replay it whenever you need.",
  },
];

function LandingPage() {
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

          <nav aria-label="Primary" className="flex items-center gap-3">
            <Link
              to="/login"
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-stone-100 hover:text-slate-900"
            >
              Log in
            </Link>
            <Link
              to="/signup"
              className="rounded-lg bg-teal-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-teal-800"
            >
              Sign up
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-5xl px-4 py-16 text-center sm:px-6 sm:py-24">
          <p className="inline-block rounded-full border border-stone-200 bg-white px-3.5 py-1 text-xs font-medium text-slate-600">
            Push-to-talk voice translation
          </p>

          <h1 className="mx-auto mt-6 max-w-2xl text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
            Speak your language.
            <br />
            <span className="text-teal-700">Understand every language.</span>
          </h1>

          <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
            Record a phrase, see the live transcript, read the translation, and
            listen back immediately in one calm workspace.
          </p>

          <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Link
              to="/app"
              className="w-full rounded-xl bg-teal-700 px-6 py-3 text-sm font-medium text-white shadow-sm hover:bg-teal-800 sm:w-auto"
            >
              Get Started
            </Link>
            <Link
              to="/login"
              className="w-full rounded-xl border border-stone-300 bg-white px-6 py-3 text-sm font-medium text-slate-700 hover:bg-stone-50 sm:w-auto"
            >
              Log in
            </Link>
          </div>
        </section>

        {/* How it works */}
        <section
          aria-labelledby="how-it-works-heading"
          className="border-t border-stone-200 bg-white py-16"
        >
          <div className="mx-auto max-w-5xl px-4 sm:px-6">
            <h2
              id="how-it-works-heading"
              className="text-center text-2xl font-semibold tracking-tight text-slate-900"
            >
              How it works
            </h2>

            <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-3">
              {STEPS.map((step) => (
                <article
                  key={step.number}
                  className="rounded-2xl border border-stone-200 bg-stone-50 p-6"
                >
                  <span className="text-xs font-semibold tracking-wider text-teal-700">
                    {step.number}
                  </span>
                  <h3 className="mt-2 text-lg font-semibold text-slate-900">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {step.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* Supported languages */}
        <section
          aria-labelledby="languages-heading"
          className="border-t border-stone-200 py-16"
        >
          <div className="mx-auto max-w-5xl px-4 text-center sm:px-6">
            <h2
              id="languages-heading"
              className="text-2xl font-semibold tracking-tight text-slate-900"
            >
              Supported languages
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Translate either direction between the languages currently
              supported by LinguaCall.
            </p>

            <div className="mx-auto mt-8 grid max-w-md grid-cols-1 gap-4 sm:grid-cols-2">
              {SUPPORTED_LANGUAGES.map((lang) => (
                <div
                  key={lang.code}
                  className="rounded-2xl border border-stone-200 bg-white px-6 py-5 shadow-sm"
                >
                  <p className="text-xl font-semibold text-slate-900">
                    {lang.nativeLabel}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">{lang.label}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-white py-6">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:flex-row sm:px-6">
          <span>LinguaCall</span>
          <span>Live push-to-talk voice translation</span>
        </div>
      </footer>
    </div>
  );
}

export default LandingPage;
