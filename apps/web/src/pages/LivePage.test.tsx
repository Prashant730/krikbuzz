import { cleanup, render, screen, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { VirtuosoMockContext } from "react-virtuoso";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { BallFeed } from "@/components/BallFeed";
import { MOCK_BALLS, MOCK_COMMENTARY, MOCK_MATCH } from "@/mocks/fixtures";
import { server } from "@/mocks/server";
import { LivePage } from "./LivePage";

beforeAll(() => server.listen({ onUnhandledFrame: "bypass" }));
afterEach(() => {
  server.resetHandlers();
  cleanup();
});
afterAll(() => server.close());

function withVirtuoso(node: React.ReactElement) {
  return (
    <VirtuosoMockContext.Provider
      value={{ viewportHeight: 600, itemHeight: 80 }}
    >
      {node}
    </VirtuosoMockContext.Provider>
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
    expect(screen.getByLabelText("Loading match")).toBeInTheDocument();

    expect(await screen.findByTestId("score-total")).toHaveTextContent("112/3");
    expect(screen.getByText("(12.4 ov)")).toBeInTheDocument();
    expect(screen.getByText("8.84")).toBeInTheDocument();
    expect(screen.getByText("168")).toBeInTheDocument();
    expect(screen.getByText("7.64")).toBeInTheDocument();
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
      await screen.findByText(new RegExp(`${longTeam}, chasing ${longTeam}`))
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "No deliveries bowled yet. The live feed will update automatically."
      )
    ).toBeInTheDocument();

    const longBall = {
      ...MOCK_BALLS[0]!,
      striker: longStriker,
      bowler: longBowler
    };
    rerender(withVirtuoso(<BallFeed balls={[longBall]} />));
    const article = screen.getByRole("article");
    expect(
      within(article).getByText(new RegExp(`${longBowler} to ${longStriker}`))
    ).toBeInTheDocument();
  });

  it("updates aria-live status region when a new ball arrives", () => {
    const { rerender } = render(
      withVirtuoso(<BallFeed balls={[MOCK_BALLS[0]!]} />)
    );
    const liveRegion = screen.getByTestId("ball-live-status");
    expect(liveRegion).toHaveAttribute("aria-live", "polite");
    expect(liveRegion).toHaveTextContent("Over 11.1: Dot ball");

    rerender(withVirtuoso(<BallFeed balls={[MOCK_BALLS[0]!, MOCK_BALLS[4]!]} />));
    expect(liveRegion).toHaveTextContent("Over 11.4: Six runs");
  });
});
