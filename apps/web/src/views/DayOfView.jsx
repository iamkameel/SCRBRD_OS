/**
 * SCRBRD — the phone screen for a driver or a groundskeeper. SCRBRD-085.
 *
 * Both roles used to land on the coordinator's desktop dashboard — a screen
 * built for someone planning a season, not someone standing at a bus door or
 * a pitch on a Saturday morning. These two views are deliberately narrow: one
 * column, large buttons, today first.
 *
 * GATED BY CAPABILITY, NEVER BY ROLE NAME. App.jsx decides whether to draw
 * DriverDayView or GroundskeeperDayView in place of the ordinary dashboard by
 * asking holdsCapability() — transport.drive for a driver, facility.manage
 * without team.manage for a groundskeeper (the thing that tells a facilities
 * account apart from a schooladmin or director of sport, who also hold
 * facility.manage but run the whole desktop). Neither view re-decides
 * anything: every read here is the same row-scoped, column-masked query the
 * desktop screens use, and every write is the same policy-governed route.
 *
 * WHAT A DRIVER READS, and why it is exactly this (db/41). A driver's role
 * holds transport.read and transport.drive but NOT fixture.read
 * (packages/policy/src/roles.mjs), and his assignment is school-wide. Until
 * db/41 that meant `/api/read/trips` came back empty for him — trip's read
 * policy resolves its school/team through a subquery on `match`, which he
 * could not read — while trip_contacts() and trip_mark() went the other way
 * and let any transport.drive holder reach every trip at the school.
 * docs/rls-anchor-audit.md §5.1 has the whole story. db/41 made both follow
 * the trip's named driver: he reads the trips that name him, the fixture of
 * each live one (opponent, start, format — `match` rows, nothing that hangs
 * off them), the manifest of his own bus on the day, and he marks his own
 * trips. Not another driver's bus at the school, and not the second bus to
 * his own fixture.
 *
 * So this view does no filtering that matters for access: the reads are
 * already his. It still keeps to trips naming him (a person who is also,
 * say, the transport coordinator reads every trip, and this screen is about
 * the ones he is driving). The ground's name comes with the fixture of a live
 * trip that names him (db/229), and nothing else of the ground does.
 */
import { Suspense, useState } from "react";
import { lazyAgain } from "../lib/lazyAgain.jsx";
import { D, textOn } from "../design/tokens.js";
import { dateStr, humanDay, humanWhen, today } from "../lib/format.js";
import { api, signedIn } from "../lib/api.js";
import { profile } from "../lib/session.js";
import { useLive } from "../lib/live.js";
import { saClock, saDate } from "../lib/saTime.js";
import { Badge, Btn, Card, EmptyState } from "../ui/primitives.jsx";
import { Icon } from "../ui/icons.jsx";
import { sidesLine } from "../lib/matchCentre.js";
import { returnOpen, stillToLeave } from "../lib/transportBook.js";
import { WhoIsOnTheBus } from "./onthebus.jsx";
import { ReturnTime } from "./tripreturn.jsx";
import { GroundskeeperDayView } from "./grounds/keeperday.jsx";   // the ground staff's, slice 0 of docs/design/GROUND_STAFF.md
// NEWSFEED.md slice 4: the news, in a chunk of its own, after his day.
const DriverNews = lazyAgain(() => import("./dayfeed.jsx").then((m) => ({ default: m.DriverNews })));

// HH:MM and the day of an instant on the SA clock (lib/saTime.js), or an em
// dash: the same clock asMatch's own `time` field uses, so a fixture's
// kickoff and a trip's departure read alike, and both read South African.
const hm = (ts) => saClock(ts) ?? "—";
const dayOf = (ts) => saDate(ts);

/**
 * A trip card: what the driver's own account can read about it, and the one
 * or two buttons trip_mark() actually accepts from this driver.
 */
function TripCard({ trip, fixture, role, onMarked }) {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const mark = async (event) => {
    setBusy(true); setSaid("");
    try {
      await api(`/api/trips/${trip.id}/mark`, { method: "POST", body: { event } });
      onMarked();
    } catch (e) {
      setSaid(e.code || e.message || "Could not save that.");
    }
    setBusy(false);
  };
  const stateColor = trip.state === "arrived" ? D.emerald : trip.state === "under_way" ? D.sky : D.textMuted;
  const stateLabel = trip.state === "arrived" ? "Arrived" : trip.state === "under_way" ? "On the road" : "Not yet departed";
  return (
    <Card data-testid="driver-trip" data-trip-id={trip.id} sx={{ padding: "16px", marginBottom: "12px" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", marginBottom: "10px" }}>
        <div>
          <div style={{ fontFamily: D.mono, fontSize: "22px", fontWeight: 700, color: D.textPrimary }}>{hm(trip.departAt)}</div>
          <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>{dayOf(trip.departAt) < dateStr(today) ? `Departure, ${humanDay(trip.departAt)}` : "Departure"}</div>
        </div>
        <Badge color={stateColor}>{stateLabel}</Badge>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginBottom: "14px" }}>
        {fixture && (
          <div data-testid="driver-trip-fixture" style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
            <Icon name="stumps"/> <strong>{sidesLine(fixture)}</strong>
            {fixture.time ? ` · starts ${fixture.time}` : ""}{fixture.format ? ` · ${fixture.format}` : ""}
            <div data-testid="driver-trip-ground" style={{ fontFamily: D.body, fontSize: "16px", fontWeight: 600, color: D.textPrimary, marginTop: "4px" }}>
              <Icon name="map-pin"/> {fixture.venue ? `To ${fixture.venue}` : "No ground is set on this match yet. Ask your coordinator."}
            </div>
          </div>
        )}
        <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
          <Icon name="map-pin"/> <strong>Pickup:</strong> {trip.pickup || "Not recorded — check with your coordinator"}
        </div>
        {(trip.reg || trip.vehicleDescription) && (
          <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
            <Icon name="van"/> <strong>{trip.reg || "Vehicle"}</strong>{trip.vehicleDescription ? ` — ${trip.vehicleDescription}` : ""}
            {trip.capacity ? ` · ${trip.capacity} seats` : ""}
          </div>
        )}
        {trip.seatsTaken != null && (
          <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>{trip.seatsTaken} passengers booked on</div>
        )}
        {trip.returnAt && (
          <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>Return by {hm(trip.returnAt)}</div>
        )}
        {trip.notes && (
          <div style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted, fontStyle: "italic" }}>{trip.notes}</div>
        )}
      </div>

      <div style={{ marginBottom: "14px" }}><WhoIsOnTheBus trip={trip} role={role}/></div>

      {said && <div role="alert" style={{ fontFamily: D.body, fontSize: "12px", color: textOn(D.rose), marginBottom: "10px" }}>{said}</div>}

      <div style={{ display: "flex", flexDirection: "column" }}>
        {trip.state === "scheduled" && (
          <Btn size="lg" data-testid="driver-trip-departed" disabled={busy} onClick={() => mark("departed")}>
            {busy ? "Saving…" : "We've left"}
          </Btn>
        )}
        {trip.state === "under_way" && (
          <Btn size="lg" variant="success" data-testid="driver-trip-arrived" disabled={busy} onClick={() => mark("arrived")}>
            {busy ? "Saving…" : "We've arrived"}
          </Btn>
        )}
      </div>
      <ReturnTime trip={trip} onChanged={onMarked}/>
    </Card>
  );
}

function DriverDayView({ role, onNav }) {
  const [nonce, setNonce] = useState(0);
  const { rows: rawTrips, live, loading, error } = useLive("trips", role, nonce);
  // The fixtures of his live trips — the only `match` rows a driver reads.
  const { rows: fixtures } = useLive("matches", role);
  const fixtureOf = (t) => fixtures.find((m) => m.id === t.matchId) ?? null;
  const myId = profile()?.user?.id;
  const his = rawTrips.filter((t) => t.driverId === myId && t.departAt);
  const mine = his.filter((t) => t.state !== "cancelled");
  const todayStr = dateStr(today);
  // Called off since he was named: said, so a trip he knew of doesn't just go. Its match isn't his to read now.
  const off = his.filter((t) => t.state === "cancelled" && dayOf(t.departAt) >= todayStr);
  // Today's, and yesterday's while it may still be out: left (its return time is his to put right) or not yet said to have.
  const todays = mine.filter((t) => dayOf(t.departAt) === todayStr || (dayOf(t.departAt) < todayStr && (returnOpen(t, Date.now()) || stillToLeave(t, Date.now()))))
    .sort((a, b) => (a.departAt < b.departAt ? -1 : 1));
  const upcoming = mine.filter((t) => dayOf(t.departAt) > todayStr)
    .sort((a, b) => (a.departAt < b.departAt ? -1 : 1)).slice(0, 5);

  return (
    <div className="os-page" data-testid="dayof-driver" style={{ maxWidth: "480px" }}>
      <div style={{ marginBottom: "18px" }}>
        <h1 style={{ fontFamily: D.head, fontSize: "20px", fontWeight: 800, color: D.textPrimary, marginBottom: "3px" }}>
          <Icon name="bus"/> Your trips
        </h1>
        <p style={{ fontFamily: D.body, fontSize: "13px", color: D.textMuted }}>
          {humanDay(Date.now())}
        </p>
      </div>

      {loading && <EmptyState loading what="your trips"/>}
      {!loading && error && <EmptyState error={error} what="your trips" onRetry={() => setNonce((n) => n + 1)}/>}
      {!loading && !error && live && mine.length === 0 && off.length === 0 && (
        <EmptyState title="No trips for you yet." sub="A trip shows here when the transport coordinator or the school office puts you down to drive it."/>
      )}

      {off.map((t) => (
        <Card key={t.id} data-testid="driver-trip-off" sx={{ padding: "12px 14px", marginBottom: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px" }}>
            <div style={{ fontFamily: D.body, fontSize: "14px", color: D.textPrimary }}>
              {humanWhen(t.departAt)}{t.pickup ? `, from ${t.pickup}` : ""}
            </div>
            <Badge color={D.rose}>Called off</Badge>
          </div>
        </Card>
      ))}

      {todays.length > 0 && (
        <>
          <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", marginBottom: "8px" }}>
            Today
          </div>
          {todays.map((t) => <TripCard key={t.id} trip={t} fixture={fixtureOf(t)} role={role} onMarked={() => setNonce((n) => n + 1)}/>)}
        </>
      )}

      {upcoming.length > 0 && (
        <>
          <div style={{ fontFamily: D.head, fontSize: "12px", fontWeight: 700, color: D.textMuted, letterSpacing: "0.08em", textTransform: "uppercase", margin: "18px 0 8px" }}>
            Coming up
          </div>
          {upcoming.map((t) => (
            <Card key={t.id} data-testid="driver-trip-upcoming" sx={{ padding: "12px 14px", marginBottom: "10px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div>
                  <div style={{ fontFamily: D.body, fontSize: "13px", fontWeight: 600, color: D.textPrimary }}>
                    {humanWhen(t.departAt)}
                  </div>
                  <div style={{ fontFamily: D.body, fontSize: "12px", color: D.textMuted }}>
                    {fixtureOf(t) ? `${sidesLine(fixtureOf(t))}${fixtureOf(t).venue ? `, to ${fixtureOf(t).venue}` : ""} · ` : ""}{t.pickup || "Pickup not recorded"}
                  </div>
                </div>
                {t.reg && <Badge color={D.teal}>{t.reg}</Badge>}
              </div>
            </Card>
          ))}
        </>
      )}

      {/* NEWSFEED.md slice 4: last, after the day's work, and only with an answer for it. */}
      {signedIn() && !loading && <Suspense fallback={null}><DriverNews role={role} onNav={onNav} trips={mine} tripsRead={{ rows: rawTrips, loading, error }}/></Suspense>}
    </div>
  );
}

export { DriverDayView, GroundskeeperDayView };
