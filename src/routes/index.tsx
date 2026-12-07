import { createFileRoute } from "@tanstack/react-router";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({ meta: [
    { title: "Insight — AI Behavioral Assessments" },
    { name: "description", content: "Explore behavioral insights, anonymous questionnaires, and personalized AI reports with Insight." },
    { property: "og:title", content: "Insight — AI Behavioral Assessments" },
    { property: "og:description", content: "Explore behavioral insights, anonymous questionnaires, and personalized AI reports with Insight." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Index,
});

function Index() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2">
          <div className="h-8 w-8 rounded-lg bg-primary" />
          <span className="text-lg font-semibold tracking-tight">Insight</span>
        </div>
        <nav className="flex items-center gap-3">
          <Link to="/auth">
            <Button variant="ghost">Sign in</Button>
          </Link>
          <Link to="/auth" search={{ mode: "signup" } as any}>
            <Button>Create account</Button>
          </Link>
        </nav>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-24 text-center">
        <p className="mb-4 text-sm font-medium text-muted-foreground">
          Personalized AI behavioral assessments
        </p>
        <h1 className="text-balance text-5xl font-semibold tracking-tight md:text-6xl">
          Understand yourself, deeply.
        </h1>
        <p className="mx-auto mt-6 max-w-2xl text-balance text-lg text-muted-foreground">
          Insight delivers invitation-only behavioral assessments analyzed by AI.
          Receive a comprehensive personality report with strengths, blind spots,
          and a 30-day improvement plan tailored to you.
        </p>
        <div className="mt-10 flex items-center justify-center gap-3">
          <Link to="/auth">
            <Button size="lg">Get started</Button>
          </Link>
        </div>
        <p className="mt-6 text-xs text-muted-foreground">
          Have an invitation link? Sign in and open it to begin.
        </p>
      </main>

      <section className="mx-auto grid max-w-5xl grid-cols-1 gap-4 px-6 pb-24 md:grid-cols-3">
        {[
          { t: "Invitation-only", d: "Every assessment is created by an administrator for one specific person." },
          { t: "AI-generated report", d: "A detailed personality analysis with scores, patterns, and a growth plan." },
          { t: "Yours to keep", d: "Download a beautifully formatted PDF report of every completed assessment." },
        ].map((f) => (
          <div key={f.t} className="rounded-xl border border-border bg-card p-6">
            <h3 className="font-medium">{f.t}</h3>
            <p className="mt-2 text-sm text-muted-foreground">{f.d}</p>
          </div>
        ))}
      </section>
    </div>
  );
}
