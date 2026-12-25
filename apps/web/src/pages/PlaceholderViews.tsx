import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface SectionPageProps {
  title: string;
  description: string;
}

function SectionPage({ title, description }: SectionPageProps) {
  return (
    <section aria-labelledby="page-heading" className="space-y-4">
      <div className="space-y-1">
        <h1 id="page-heading" className="text-xl font-bold tracking-tight">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Ready for real-time match data.
          </p>
        </CardContent>
      </Card>
    </section>
  );
}

export function LivePage() {
  return (
    <SectionPage
      title="Live Match"
      description="Ball-by-ball scoreboard, live delivery feed, and grounded commentary."
    />
  );
}

export function PredictPage() {
  return (
    <SectionPage
      title="Over Predictions"
      description="Pick the runs bucket for the next over (0–5, 6–10, or 11+)."
    />
  );
}

export function ChatPage() {
  return (
    <SectionPage
      title="Match Chat"
      description="Moderated real-time fan chat for the current match."
    />
  );
}

export function AskPage() {
  return (
    <SectionPage
      title="Ask the Match"
      description="Ask factual questions grounded strictly in the live match state."
    />
  );
}

export function LeadersPage() {
  return (
    <SectionPage
      title="Leaderboard"
      description="Cumulative prediction points across all match cycles."
    />
  );
}

export function LoginPage() {
  return (
    <SectionPage
      title="Sign in"
      description="Access predictions, live chat, and Ask the Match."
    />
  );
}

export function SignupPage() {
  return (
    <SectionPage
      title="Create account"
      description="Join Krikbuzz Live to predict overs and chat with fans."
    />
  );
}
