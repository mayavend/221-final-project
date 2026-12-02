import Link from "next/link";

const tools = [
  {
    href: "/log-entry",
    title: "Log a meal or exercise",
    description: "Record what happened and when, even if you have no glucose reading to add.",
  },
  {
    href: "/cgm",
    title: "Review sensor history",
    description: "See your readings on a timeline alongside meals and workouts.",
  },
  {
    href: "/report",
    title: "Prepare a report",
    description: "Review your saved entries and print a summary.",
  },
];

export default function LandingPage() {
  return (
    <div className="grid gap-6 pb-10 lg:grid-cols-[1.5fr_1fr]">
      <section className="flex flex-col justify-center rounded-[32px] border border-sky-100 bg-white px-6 py-10 shadow-[0_18px_45px_rgba(148,163,184,0.14)] sm:px-10 sm:py-14">
        <h1 className="max-w-[13ch] text-balance text-4xl font-semibold tracking-tight text-slate-950 sm:text-6xl">
          Glucose history and daily logs
        </h1>
        <p className="mt-5 max-w-xl text-lg leading-8 text-slate-600">
          Import your Dexcom Clarity readings and see how they line up with the meals and exercise you log.
        </p>
        <div className="mt-8 flex flex-wrap gap-3">
          <Link href="/import-glucose" className="rounded-full bg-sky-700 px-5 py-3 font-semibold text-white transition-colors hover:bg-sky-800">
            Import Dexcom CSV
          </Link>
          <Link href="/dashboard" className="rounded-full border border-sky-200 px-5 py-3 font-semibold text-sky-800 transition-colors hover:bg-sky-50">
            Open Dashboard
          </Link>
        </div>
        <p className="mt-8 border-t border-sky-100 pt-4 text-sm leading-6 text-slate-600">
          This browser saves your readings and logs. You can come back to them without creating an account.
        </p>
      </section>

      <section aria-label="Tracking tools" className="grid gap-3">
        {tools.map(({ href, title, description }) => (
          <Link key={href} href={href} className="group flex flex-col justify-center rounded-3xl border border-sky-100 bg-sky-50/80 px-6 py-5 transition-colors hover:border-sky-300 hover:bg-white sm:px-8">
            <h2 className="text-xl font-semibold text-slate-900 group-hover:text-sky-800">{title}</h2>
            <p className="mt-2 leading-6 text-slate-600">{description}</p>
          </Link>
        ))}
      </section>
    </div>
  );
}
