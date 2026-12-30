/**
 * Booking a vehicle and a trip (Logistics → transport): the pure half,
 * lib/transportBook.js.
 *
 *   - the forms are checked for what is missing before anything is sent, and
 *     seats against the bus are NOT: the database says that, in its words
 *   - the bodies are what transportRoutes() reads, and an empty optional field
 *     is left out, never sent as a date or a zero
 *   - only fixtures the caller's school hosts, with no bus yet, are offered; a
 *     fixture another school hosts is counted, not offered
 *   - only the host school's own vehicles in service can be named
 *   - every refusal transportRoutes() answers has words, a refusal and a
 *     failure are told apart, and the server's own reason is passed through
 *
 *   node apps/web/test/transport-book.test.mjs
 */
import { readFileSync } from "node:fs";
import {
  VEHICLE_CONDITIONS, VEHICLE_KINDS, fixtureLine, transportWords, tripBody, tripChange, tripChangeWords, tripOffWords, returnAsk, returnInstant, returnOpen, stillToLeave, boxTime, tripProblem,
  driversFor, unbookedFixtures, vehicleBody, vehicleLabel, vehicleProblem, vehiclesFor,
} from "../src/lib/transportBook.js";

let pass = 0, fail = 0;
const ok = (n, c, d) => { if (c) pass++; else { fail++; console.log("  ✗", n, d ? `— ${String(d).slice(0, 240)}` : ""); } };
const group = (t) => console.log("\n" + t);

const HIL = "11111111-1111-1111-1111-111111111111";
const WES = "22222222-2222-2222-2222-222222222222";

group("The vehicle form");
{
  const good = { registration: "WES DEMO 2", description: "Quantum 22-seater", kind: "minibus", capacity: "22" };
  ok("a full form can go", vehicleProblem(good) === null);
  ok("no registration", /registration/.test(vehicleProblem({ ...good, registration: "  " })));
  ok("no description", /Describe/.test(vehicleProblem({ ...good, description: "" })));
  ok("no seats", /1 to 80/.test(vehicleProblem({ ...good, capacity: "" })));
  ok("0 seats", /1 to 80/.test(vehicleProblem({ ...good, capacity: "0" })));
  ok("81 seats", /1 to 80/.test(vehicleProblem({ ...good, capacity: "81" })));
  ok("half a seat", /1 to 80/.test(vehicleProblem({ ...good, capacity: "22.5" })));
  ok("80 seats is the most", vehicleProblem({ ...good, capacity: "80" }) === null);
  const b = vehicleBody({ ...good, registration: " WES DEMO 2 ", condition: "", nextServiceOn: "", insuranceExpiresOn: "", roadworthyExpiresOn: "" }, HIL);
  ok("the body is what POST /api/vehicles reads", b.schoolId === HIL && b.registration === "WES DEMO 2" && b.description === "Quantum 22-seater" && b.kind === "minibus" && b.capacity === 22, JSON.stringify(b));
  ok("an empty condition and empty dates are left out, not sent as nothing in particular", !("condition" in b) && !("nextServiceOn" in b) && !("insuranceExpiresOn" in b) && !("roadworthyExpiresOn" in b), JSON.stringify(b));
  const d = vehicleBody({ ...good, condition: "good", nextServiceOn: "2026-12-01", insuranceExpiresOn: "2027-03-01", roadworthyExpiresOn: "2027-02-01" }, HIL);
  ok("a date typed is sent as typed", d.condition === "good" && d.nextServiceOn === "2026-12-01" && d.insuranceExpiresOn === "2027-03-01" && d.roadworthyExpiresOn === "2027-02-01");
  ok("an unset kind is a minibus, as the route's own default", vehicleBody({ ...good, kind: "" }, HIL).kind === "minibus");

  // The kinds and conditions on offer are the ones the route and the table accept.
  const route = readFileSync(new URL("../../../services/api/write/events-api.mjs", import.meta.url), "utf8");
  ok("every kind offered is one the route accepts", VEHICLE_KINDS.every((k) => route.includes(`"${k.value}"`)));
  ok("every condition offered is one the route accepts", VEHICLE_CONDITIONS.filter((c) => c.value).every((c) => route.includes(`"${c.value}"`)));
  ok("...and the route accepts no kind that is not offered", ["bus", "minibus", "van", "car"].every((k) => VEHICLE_KINDS.some((x) => x.value === k)));
}

group("The trip form");
{
  const good = { vehicleId: "v1", departAt: "2026-10-12T13:00", returnAt: "2026-10-12T18:00", seatsTaken: "14" };
  ok("a full form can go", tripProblem(good) === null);
  ok("a form with only a vehicle and a departure can go", tripProblem({ vehicleId: "v1", departAt: "2026-10-12T13:00" }) === null);
  ok("no vehicle", /Choose the vehicle/.test(tripProblem({ ...good, vehicleId: "" })));
  ok("no departure", /when it leaves/.test(tripProblem({ ...good, departAt: "" })));
  ok("a return before the departure", /before the departure/.test(tripProblem({ ...good, returnAt: "2026-10-12T12:00" })));
  ok("a return at the departure is allowed (the table says the same)", tripProblem({ ...good, returnAt: "2026-10-12T13:00" }) === null);
  ok("negative seats", /Seats taken/.test(tripProblem({ ...good, seatsTaken: "-1" })));
  ok("fractional seats", /Seats taken/.test(tripProblem({ ...good, seatsTaken: "1.5" })));
  ok("zero seats taken is allowed", tripProblem({ ...good, seatsTaken: "0" }) === null);
  ok("seats against the bus are the database's to refuse", tripProblem({ ...good, seatsTaken: "400" }) === null);
  const b = tripBody({ vehicleId: "v1", driverId: "", departAt: "2026-10-12T13:00", returnAt: "", pickup: "  ", seatsTaken: "" });
  ok("the body carries the vehicle and the departure as an instant", b.vehicleId === "v1" && /^\d{4}-\d{2}-\d{2}T.*Z$/.test(b.departAt), JSON.stringify(b));
  ok("the departure is the minute typed on the school's clock", new Date(b.departAt).getTime() === new Date("2026-10-12T13:00:00+02:00").getTime());
  ok("no driver, no return, no pick-up and no seats are left out, never sent as zero or empty", !("driverId" in b) && !("returnAt" in b) && !("pickup" in b) && !("seatsTaken" in b), JSON.stringify(b));
  const f = tripBody({ ...good, driverId: "d1", pickup: " Main gate " });
  ok("everything typed is sent", f.driverId === "d1" && f.pickup === "Main gate" && f.seatsTaken === 14 && typeof f.returnAt === "string");
  ok("zero seats taken is sent as 0", tripBody({ ...good, seatsTaken: "0" }).seatsTaken === 0);
}

// A fixture whose day has gone by needs no bus (lib/matchDay.js): this is the week before it.
Date.now = () => Date.parse("2026-10-08T09:00:00+02:00");
group("Which fixtures are offered, and which vehicles");
{
  const m = (id, over) => ({ id, status: "upcoming", schoolId: HIL, homeTeam: "1XI", awayTeam: "Kearsney", date: "2026-10-12", ...over });
  const matches = [m("a"), m("b"), m("c", { schoolId: WES }), m("d", { status: "complete" }), m("e", { status: "live" }), m("f", { schoolId: null })];
  const trips = [{ matchId: "b", state: "scheduled" }];
  const { bookable, elsewhere } = unbookedFixtures({ matches, trips, mySchools: [HIL] });
  ok("a fixture the school hosts with no bus is offered", bookable.map((x) => x.id).join() === "a", bookable.map((x) => x.id).join());
  ok("one that has a bus is not", !bookable.some((x) => x.id === "b"));
  ok("a fixture another school hosts is not offered, but is counted", elsewhere.map((x) => x.id).sort().join() === "c,f", elsewhere.map((x) => x.id).join());
  ok("a played or live fixture is neither", ![...bookable, ...elsewhere].some((x) => ["d", "e"].includes(x.id)));
  ok("a cancelled trip does not count as a bus", unbookedFixtures({ matches, trips: [{ matchId: "a", state: "cancelled" }], mySchools: [HIL] }).bookable.some((x) => x.id === "a"));
  ok("a school with no right anywhere is offered nothing", unbookedFixtures({ matches, trips, mySchools: [] }).bookable.length === 0);
  ok("a fixture line names the sides and the day", /^1XI v Kearsney · Mon 12 Oct( 2\d{3})?$/.test(fixtureLine(m("a"))), fixtureLine(m("a")));
  ok("...the full side names where the read has them, and the time", /^Westville 1XI v Kearsney College 1XI · Mon 12 Oct( 2\d{3})?, 09:00$/.test(fixtureLine(m("a", { homeLabel: "Westville 1XI", awayLabel: "Kearsney College 1XI", time: "09:00" }))));
  ok("...and an opponent not yet named is said so", /to be named/.test(fixtureLine({ homeTeam: "1XI", awayTeam: null })));

  const vs = [
    { id: "1", school: HIL, active: true, reg: "A", capacity: 22 },
    { id: "2", school: HIL, active: false, reg: "B", capacity: 14 },
    { id: "3", school: WES, active: true, reg: "C", capacity: 22 },
  ];
  ok("only the host school's own vehicle in service can be named", vehiclesFor(vs, HIL).map((v) => v.id).join() === "1");
  const us = [
    // Only live drivers come back at all: school_drivers(), db/99 §209 (driver).
    { id: "d1", name: "B Ngcobo", school: HIL },
    { id: "d0", name: "A Driver", school: HIL },
    { id: "d3", name: "Elsewhere", school: WES },
  ];
  ok("the drivers on offer are the host school's, in name order", driversFor(us, HIL).map((u) => u.id).join() === "d0,d1", driversFor(us, HIL).map((u) => u.id).join());
  ok("a reader given no drivers is offered no driver, not an invented one", driversFor([], HIL).length === 0 && driversFor(undefined, HIL).length === 0);
  ok("a vehicle's line says its seats and its cover", vehicleLabel({ reg: "KZN 482 GP", description: "Quantum", capacity: 22, coverState: "current" }) === "KZN 482 GP, Quantum · 22 seats · cover current");
  ok("a lapse is said before the booking", /lapsed/.test(vehicleLabel({ reg: "X", capacity: 5, coverState: "expired" })));
  ok("...and an unrecorded date is not called current", /not recorded/.test(vehicleLabel({ reg: "X", capacity: 5, coverState: "unknown" })));
}

group("A booked trip put right");
{
  const trip = { vehicleId: "v1", reg: "OLD 1", departAt: "2099-01-05T06:00:00.000Z", returnAt: "2099-01-05T15:00:00.000Z", driverId: "d1" };
  const f = { vehicleId: "v1", departAt: boxTime(trip.departAt), returnAt: boxTime(trip.returnAt) };
  ok("an instant is in the box on the school's clock, whatever the phone's", f.departAt === "2099-01-05T08:00", f.departAt);
  ok("nothing different sends nothing", Object.keys(tripChange(f, trip)).length === 0);
  const early = tripChange({ ...f, departAt: "2099-01-05T07:30" }, trip);
  ok("a new time sends that time alone", JSON.stringify(early) === JSON.stringify({ departAt: "2099-01-05T05:30:00.000Z" }), JSON.stringify(early));
  const words = tripChangeWords(early, trip, null);
  ok("...and says the new, the old and who is told", /It leaves .*07:30 \(it was .*08:00\)/.test(words) && /families, its boys and its staff are told once/.test(words) && /so is the driver/.test(words), words);
  const van = tripChange({ ...f, vehicleId: "v2" }, trip);
  ok("a new vehicle sends the vehicle alone, and only the driver is told", JSON.stringify(van) === '{"vehicleId":"v2"}' && /The vehicle is NEW 2 \(it was OLD 1\)\. Only the driver is told\.$/.test(tripChangeWords(van, trip, "NEW 2")), tripChangeWords(van, trip, "NEW 2"));
  ok("...or nobody, where no driver is named", /nobody is told/.test(tripChangeWords(van, { ...trip, driverId: null }, "NEW 2")));
  const open = tripChange({ ...f, returnAt: "" }, trip);
  ok("a return time taken off is sent as none", open.returnAt === null && /no time to be back yet \(it was/.test(tripChangeWords(open, trip, null)));
}

group("A bus called off, and the time it is back");
{
  const trip = { departAt: "2026-03-07T06:00:00Z", returnAt: "2026-03-07T15:45:00Z", departedAt: "2026-03-07T06:05:00Z", driverId: "d1", state: "under_way" };
  const at = (iso) => new Date(iso).getTime();
  ok("calling off says when it was to leave, and who is told", /^Call this bus off\? It was to leave .*08:00\. The side's families, its boys and its staff are told once, and so is the driver\./.test(tripOffWords(true, trip)), tripOffWords(true, trip));
  ok("putting it back on says when it leaves", /^Put this bus back on\? It leaves .*08:00\. .*told once\.$/.test(tripOffWords(false, { ...trip, driverId: null })), tripOffWords(false, { ...trip, driverId: null }));
  const ask = returnAsk("2026-03-07T18:30", trip, at("2026-03-07T15:50:00Z"));
  ok("the time it is back is asked with the time it was", /back .*18:30, it was .*17:45\?/.test(ask.text ?? ""), JSON.stringify(ask));
  ok("...on the school's clock", returnInstant("2026-03-07T18:30") === "2026-03-07T16:30:00.000Z");
  ok("the same time, a time gone by and no time are said so", ["2026-03-07T17:45", "2026-03-07T17:00", ""].every((v) => returnAsk(v, trip, at("2026-03-07T15:50:00Z")).problem));
  ok("it moves from the bus leaving to six hours after it was due", returnOpen(trip, at("2026-03-07T21:45:00Z")) && !returnOpen(trip, at("2026-03-07T21:46:00Z")) && !returnOpen({ ...trip, departedAt: null }, at("2026-03-07T15:00:00Z")) && !returnOpen({ ...trip, state: "cancelled" }, at("2026-03-07T15:00:00Z")));
  ok("...or eighteen after it left, where no time was given", returnOpen({ ...trip, returnAt: null }, at("2026-03-08T00:05:00Z")) && !returnOpen({ ...trip, returnAt: null }, at("2026-03-08T00:06:00Z")));
}

group("A bus due late yesterday that nobody said had left");
{
  const at = (/** @type {string} */ iso) => Date.parse(iso);
  // Due 23:00 on the 7th, South African time, back 00:30.
  const late = { state: "scheduled", departedAt: null, departAt: "2026-03-07T21:00:00Z", returnAt: "2026-03-07T22:30:00Z" };
  ok("at 23:50 it is today's, not yesterday's", !stillToLeave(late, at("2026-03-07T21:50:00Z")));
  ok("at 00:10 it is still his", stillToLeave(late, at("2026-03-07T22:10:00Z")));
  ok("...and no longer once it was due back", !stillToLeave(late, at("2026-03-07T22:30:00Z")));
  ok("...twelve hours from leaving where no time was given", stillToLeave({ ...late, returnAt: null }, at("2026-03-08T08:59:00Z")) && !stillToLeave({ ...late, returnAt: null }, at("2026-03-08T09:00:00Z")));
  ok("never one called off, arrived or already left", !stillToLeave({ ...late, state: "cancelled" }, at("2026-03-07T22:10:00Z"))
     && !stillToLeave({ ...late, state: "arrived" }, at("2026-03-07T22:10:00Z")) && !stillToLeave({ ...late, state: "under_way", departedAt: late.departAt }, at("2026-03-07T22:10:00Z")));
  ok("nor one from two days ago", !stillToLeave({ ...late, returnAt: "2026-03-10T00:00:00Z" }, at("2026-03-08T22:10:00Z")));
}

group("Every refusal has words");
{
  const err = (status, code, detail) => Object.assign(new Error(code), { status, code, detail });
  const say = (status, code, detail) => transportWords(err(status, code, detail));
  const route = readFileSync(new URL("../../../services/api/write/events-api.mjs", import.meta.url), "utf8");
  // Every code transportRoutes() can answer, read from the route.
  const from = route.indexOf("export function transportRoutes");
  const body = route.slice(from, route.indexOf("export function officialRoutes"));
  const codes = new Set([...body.matchAll(/err\("([a-z_]+)"/g)].map((m) => m[1]));
  for (const c of ["invalid_trip", "vehicle_already_on_this_fixture", "no_such_match_or_vehicle", "not_permitted"]) if (body.includes(`"${c}"`)) codes.add(c);
  codes.delete("event_invalid");   // the driver's mark: not this screen
  ok("the route answers at least a dozen codes", codes.size >= 12, [...codes].join());
  for (const c of codes) {
    const w = say(c === "not_permitted" ? 403 : c === "invalid_trip" ? 422 : 400, c, c === "invalid_trip" ? "vehicle X seats 14, and this trip names 15 passengers" : undefined);
    ok(`${c}: a refusal in a sentence, never the code`, w.kind === "refused" && w.text.length > 25 && !w.text.includes(c), w.text);
    ok(`${c}: says nothing was changed`, /Nothing was changed/.test(w.text), w.text);
  }
  const cap = say(422, "invalid_trip", "vehicle KZN 119 KP seats 14, and this trip names 15 passengers");
  ok("the database's own reason is passed through", /KZN 119 KP seats 14, and this trip names 15 passengers/.test(cap.text), cap.text);
  const lapsed = say(422, "invalid_trip", "vehicle KZN 482 GP: insurance expired on 2026-09-01. Renew it, or record the renewal, before it carries a side");
  ok("...and the lapsed cover with it, with one full stop between the sentences", /insurance expired on 2026-09-01\. Renew it/.test(lapsed.text) && !/\.\./.test(lapsed.text), lapsed.text);
  ok("a return before the departure is said plainly, not as a constraint name",
     /return time is before the departure/.test(say(422, "invalid_trip", 'new row for relation "trip" violates check constraint "trip_returns_after_departure"').text));
  ok("a trip refused with no reason still says it was refused", /refused/.test(say(422, "invalid_trip").text));
  ok("a host rule refusal says whose trip it is", /belongs to the school hosting the fixture/.test(say(403, "not_permitted").text));
  ok("a double booking says to choose another vehicle", /another vehicle/.test(say(409, "vehicle_already_on_this_fixture").text));
  ok("a session that ended is a refusal that says to sign in", say(401, "session_revoked").kind === "refused" && /Sign in again/.test(say(401, "session_revoked").text));
  const none = transportWords(new Error("fetch failed"));
  ok("no answer at all is a failure, said so", none.kind === "failed" && /Could not reach SCRBRD/.test(none.text), none.text);
  const odd = say(500, "error");
  ok("a code nobody knows is a failure that shows it", odd.kind === "failed" && /\(error\)/.test(odd.text) && /Nothing was changed/.test(odd.text), odd.text);
  ok("a word on Object.prototype is not a refusal", transportWords(err(400, "constructor")).kind === "failed");
}

console.log(`\nTRANSPORT BOOKING: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
