import { cleanup, render, screen, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { MemoryRouter } from "react-router";
import { VirtuosoMockContext } from "react-virtuoso";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { MOCK_BALLS, MOCK_COMMENTARY, MOCK_MATCH } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { BallFeed } from "@/ui/KrikbuzzUI";
import { mapBall } from "@/ui/mappers";
import { LivePage } from "./LivePage";

beforeAll(() => server.listen({ onUnhandledFrame: "bypass" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
});
afterAll(() => server.close());

function withVirtuoso(node: React.ReactElement) {
  return (
    <MemoryRouter>
      <VirtuosoMockContext.Provider
        value={{ viewportHeight: 600, itemHeight: 80 }}
      >
        {node}
      </VirtuosoMockContext.Provider>
    </MemoryRouter>
  );
}

describe("LivePage and BallFeed", () => {
  it("shows loading state then renders scoreboard and virtualised balls with commentary", async () => {
    server.use(
      http.get("/api/matches", async () => {
        await delay(50);
        return HttpResponse.json({ matches: [MOCK_MATCH] });
      })
    );

    render(
      withVirtuoso(
        <LivePage commentaryBySeq={MOCK_COMMENTARY} enableSocket={false} />
      )
    );
    expect(screen.getByText("Loading match…")).toBeInTheDocument();

    expect(await screen.findByTestId("score-total")).toHaveTextContent("112/3");
    expect(screen.getByText("12.4 overs")).toBeInTheDocument();
    expect(screen.getByText("56 needed from 44 balls")).toBeInTheDocument();
    expect(screen.getByText("Run rate 8.84")).toBeInTheDocument();
    expect(screen.getByText("Target 168")).toBeInTheDocument();
    expect(screen.getByText("Required 7.64")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "Kabir Sen launches Dev Malik cleanly over long-on for six."
      )
    ).toBeInTheDocument();
  });

  it("renders empty state when there are no matches", async () => {
    server.use(
      http.get("/api/matches", () => HttpResponse.json({ matches: [] }))
    );

    render(withVirtuoso(<LivePage enableSocket={false} />));
    expect(
      await screen.findByText("No live match is available right now.")
    ).toBeInTheDocument();
  });

  it("renders empty ball feed state and handles long player/team names", async () => {
    const longTeam = "SupercalifragilisticexpialidociousMetropolitanStrikersXI";
    const longStriker = "Venkatanarasimharajuvaripeta Subramanian Krishnaswamy";
    const longBowler = "Prabhakarnasripalavardhana Chandrasekharan";

    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [
            {
              ...MOCK_MATCH,
              name: `${longTeam} vs ${longTeam}`,
              score: {
                ...MOCK_MATCH.score,
                battingTeam: longTeam,
                bowlingTeam: longTeam
              }
            }
          ]
        })
      ),
      http.get("/api/matches/:id/balls", () => HttpResponse.json({ balls: [] }))
    );

    const { rerender } = render(withVirtuoso(<LivePage enableSocket={false} />));
    expect(
      await screen.findByText(`${longTeam}, chasing ${longTeam}`)
    ).toBeInTheDocument();
    expect(screen.getByText("Waiting for the first ball.")).toBeInTheDocument();

    const longBall = mapBall({
      ...MOCK_BALLS[0]!,
      striker: longStriker,
      bowler: longBowler
    });
    rerender(withVirtuoso(<BallFeed balls={[longBall]} />));
    const article = screen.getByRole("article");
    expect(
      within(article).getByText(new RegExp(`^${longBowler} to ${longStriker}$`))
    ).toBeInTheDocument();
  });

  it("updates aria-live status region when a new ball arrives", () => {
    const first = mapBall(MOCK_BALLS[0]!);
    const later = mapBall(MOCK_BALLS[4]!);

    const { rerender } = render(withVirtuoso(<BallFeed balls={[first]} />));
    const liveRegion = screen.getByTestId("ball-live-status");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
    expect(liveRegion).toHaveTextContent("Over 11.1: Dot ball");

    rerender(withVirtuoso(<BallFeed balls={[later, first]} />));
    expect(liveRegion).toHaveTextContent("Over 11.4: Six runs");
  });

  it("shows first-innings progress bar before a target is set", async () => {
    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [
            {
              ...MOCK_MATCH,
              score: {
                ...MOCK_MATCH.score,
                innings: 1,
                legalBalls: 81,
                overs: "13.3",
                target: null,
                requiredRunRate: null
              }
            }
          ]
        })
      ),
      http.get("/api/matches/:id/balls", () => HttpResponse.json({ balls: [] }))
    );

    render(withVirtuoso(<LivePage enableSocket={false} />));
    expect(
      await screen.findByText("39 balls left in innings")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "81 of 120 balls bowled" })
    ).toBeInTheDocument();
    expect(screen.getByText("1st innings · 20 ov")).toBeInTheDocument();
  });

  it("shows innings break target and completed match result", async () => {
    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [
            {
              ...MOCK_MATCH,
              status: "innings_break",
              score: {
                ...MOCK_MATCH.score,
                innings: 1,
                legalBalls: 120,
                overs: "20.0",
                target: 168,
                requiredRunRate: null,
                status: "innings_break",
                result: null
              }
            }
          ]
        })
      ),
      http.get("/api/matches/:id/balls", () => HttpResponse.json({ balls: [] }))
    );

    const { unmount } = render(withVirtuoso(<LivePage enableSocket={false} />));
    expect(
      await screen.findByText("Innings break · Target 168")
    ).toBeInTheDocument();
    unmount();

    server.use(
      http.get("/api/matches", () =>
        HttpResponse.json({
          matches: [
            {
              ...MOCK_MATCH,
              status: "completed",
              score: {
                ...MOCK_MATCH.score,
                runs: 168,
                status: "completed",
                result: "Bengaluru Bolts won by 7 wickets"
              }
            }
          ]
        })
      )
    );
    render(withVirtuoso(<LivePage enableSocket={false} />));
    expect(
      await screen.findByText("Bengaluru Bolts won by 7 wickets")
    ).toBeInTheDocument();
  });
});
