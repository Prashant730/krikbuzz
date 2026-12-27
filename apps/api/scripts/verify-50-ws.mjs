// Usage:
//   LIVE_URL=http://127.0.0.1:3000 ADMIN_EMAIL=... ADMIN_PASSWORD=... node apps/api/scripts/verify-50-ws.mjs
import { WebSocket } from "ws";

const baseUrl = (process.env.LIVE_URL ?? "").replace(/\/+$/, "");
if (!baseUrl) {
  console.error("Set LIVE_URL=http(s)://... before running.");
  process.exit(1);
}
const wsUrl = `${baseUrl.replace(/^http/, "ws")}/ws`;
const matchId = process.env.MATCH_ID ?? "demo";
const clientCount = Number(process.env.CLIENTS ?? 50);

async function triggerBall(adminToken) {
  const res = await fetch(`${baseUrl}/api/matches/${encodeURIComponent(matchId)}/simulate`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${adminToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({})
  });
  if (!res.ok) throw new Error(`simulate failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.ball.seq;
}

async function loginAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return null;
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  if (!res.ok) throw new Error(`admin login failed: ${res.status}`);
  const data = await res.json();
  return data.token;
}

function connectClient(since) {
  return new Promise((resolve, reject) => {
    const received = [];
    const seenBallSeqs = new Set();
    const receivedAt = new Map();
    let dupCount = 0;
    const url = since === undefined
      ? `${wsUrl}?matchId=${encodeURIComponent(matchId)}`
      : `${wsUrl}?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    const ws = new WebSocket(url);
    ws.on("message", (raw) => {
      const msg = JSON.parse(raw.toString("utf8"));
      if (msg.type === "ball") {
        if (seenBallSeqs.has(msg.seq)) dupCount += 1;
        seenBallSeqs.add(msg.seq);
        if (!receivedAt.has(msg.seq)) receivedAt.set(msg.seq, Date.now());
        received.push(msg.seq);
      }
    });
    ws.once("open", () => resolve({ ws, received, seenBallSeqs, receivedAt, getDupCount: () => dupCount }));
    ws.once("error", reject);
  });
}

async function waitForNextSeq(clients, minSeqExclusive, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    for (const c of clients) {
      const next = c.received.find((s) => s > minSeqExclusive);
      if (next !== undefined) return next;
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  throw new Error(`Timed out waiting for any ball > ${minSeqExclusive}`);
}

async function waitForSeq(clients, targetSeq, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (clients.every((c) => c.seenBallSeqs.has(targetSeq))) {
      const times = clients.map((c) => c.receivedAt.get(targetSeq));
      return {
        elapsedMs: Date.now() - start,
        spreadMs: Math.max(...times) - Math.min(...times)
      };
    }
    await new Promise((r) => setTimeout(r, 15));
  }
  const missing = clients.filter((c) => !c.seenBallSeqs.has(targetSeq)).length;
  throw new Error(`Timed out waiting for seq=${targetSeq}; ${missing}/${clients.length} clients missing`);
}

async function main() {
  const matchesRes = await fetch(`${baseUrl}/api/matches`);
  if (!matchesRes.ok) throw new Error(`/api/matches failed: ${matchesRes.status}`);
  const { matches } = await matchesRes.json();
  const initialLastSeq = matches[0].lastSeq;
  console.log(`Initial match=${matchId} cycle=${matches[0].cycle} lastSeq=${initialLastSeq}`);

  const adminToken = await loginAdmin();
  const clients = await Promise.all(
    Array.from({ length: clientCount }, () => connectClient(undefined))
  );
  console.log(`Connected ${clients.length} WebSocket clients to ${wsUrl}`);

  // Phase A: Live fan-out latency check
  const targetSeq1 = adminToken
    ? await triggerBall(adminToken)
    : await waitForNextSeq(clients, initialLastSeq, 8000);
  const { elapsedMs: elapsed1, spreadMs: spread1 } = await waitForSeq(
    clients,
    targetSeq1,
    adminToken ? 2000 : 6000
  );
  console.log(
    `LIVE_DELIVERY: ${clients.length}/${clients.length} clients received seq=${targetSeq1} | spread=${spread1}ms wait=${elapsed1}ms`
  );

  // Phase B: Disconnect 10 clients, wait for 2 more balls, reconnect them with since=targetSeq1
  const disconnected = clients.splice(0, 10);
  for (const c of disconnected) c.ws.close();
  await new Promise((r) => setTimeout(r, 80));

  const targetSeq2 = adminToken
    ? await triggerBall(adminToken)
    : await waitForNextSeq(clients, targetSeq1, 8000);
  const targetSeq3 = adminToken
    ? await triggerBall(adminToken)
    : await waitForNextSeq(clients, targetSeq2, 8000);
  await waitForSeq(clients, targetSeq3, adminToken ? 3000 : 8000);

  // Reconnect the 10 clients from their last seen seq=targetSeq1
  const reconnected = await Promise.all(
    Array.from({ length: 10 }, () => connectClient(targetSeq1))
  );
  await waitForSeq(reconnected, targetSeq2, 5000);
  await waitForSeq(reconnected, targetSeq3, 5000);

  const gaps = reconnected.filter((c) => {
    for (let s = targetSeq1 + 1; s <= targetSeq3; s += 1) {
      if (!c.seenBallSeqs.has(s)) return true;
    }
    return false;
  }).length;
  const dups = [...clients, ...reconnected].reduce((sum, c) => sum + c.getDupCount(), 0);
  console.log(`RECONNECT_CHECK: 10/10 reconnected clients recovered seq ${targetSeq1 + 1}..${targetSeq3} | gaps=${gaps} duplicates=${dups}`);

  for (const c of [...clients, ...reconnected]) c.ws.close();

  if (spread1 >= 1000) {
    throw new Error(`Fan-out spread exceeded 1000ms (${spread1}ms)`);
  }
  if (gaps > 0 || dups > 0) {
    throw new Error(`Integrity failure: gaps=${gaps} duplicates=${dups}`);
  }
  console.log("VERIFY_50_WS: PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
