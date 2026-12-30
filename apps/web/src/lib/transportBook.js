/**
 * SCRBRD — booking a vehicle and a trip (Logistics → transport).
 *
 * The pure half of views/transportbook.jsx. Two routes, both under
 * `transport.manage` (transportRoutes() in services/api/write/events-api.mjs):
 *
 *   POST /api/vehicles           { schoolId, registration, description, kind,
 *                                  capacity, condition?, nextServiceOn?,
 *                                  insuranceExpiresOn?, roadworthyExpiresOn? }
 *   POST /api/matches/:id/trip   { vehicleId, driverId?, departAt, returnAt?,
 *                                  pickup?, seatsTaken? }
 *   POST /api/trips/:id          { departAt?, returnAt?, vehicleId? }  a booked trip
 *                                  put right, until the bus has left; what is sent changes
 *
 * What this decides: what to offer (a fixture the caller's school hosts, with
 * no bus yet, and that school's own vehicles) and what to say. What it does
 * not: whether a trip is allowed. The database does, and its reasons are shown
 * as it gives them (a bus that seats fourteen carrying fifteen, a lapsed
 * insurance date, another school's vehicle).
 *
 * A TRIP BELONGS TO THE HOST SCHOOL. The route writes school_id from the
 * fixture (match_school()), never from the request, so a school that is only
 * the visitor cannot book a bus to a fixture another school hosts; it is
 * refused as not_permitted. Such a fixture is named, plainly, and not offered.
 */
import { kindOf } from "./matchDay.js";
import { humanWhen } from "./format.js";
import { saDate } from "./saTime.js";
import { NOT_AT_PRESENT } from "./workStop.js";

/** @type {readonly { value: string, label: string }[]} */
export const VEHICLE_KINDS = Object.freeze([
  { value: "minibus", label: "Minibus" },
  { value: "bus", label: "Bus" },
  { value: "van", label: "Van" },
  { value: "car", label: "Car" },
]);

/** @type {readonly { value: string, label: string }[]} */
export const VEHICLE_CONDITIONS = Object.freeze([
  { value: "", label: "Not recorded" },
  { value: "excellent", label: "Excellent" },
  { value: "good", label: "Good" },
  { value: "fair", label: "Fair" },
  { value: "poor", label: "Poor" },
  { value: "off_road", label: "Off the road" },
]);

/** A whole number from `lo` to `hi`, or null. @param {unknown} v */
const whole = (v, lo, hi) => {
  const s = String(v ?? "").trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= lo && n <= hi ? n : null;
};

/**
 * What the Add a vehicle form is missing, before anything is sent. null when it can go.
 * @param {{ registration?: string, description?: string, capacity?: string }} f
 * @returns {string | null}
 */
export function vehicleProblem(f) {
  if (!String(f.registration ?? "").trim()) return "Give the registration.";
  if (!String(f.description ?? "").trim()) return "Describe the vehicle, for example Quantum 22-seater.";
  if (whole(f.capacity, 1, 80) === null) return "Seats must be a whole number from 1 to 80.";
  return null;
}

/**
 * The body POST /api/vehicles takes. Empty optional fields are left out, so a
 * date nobody typed stays "not recorded" and never becomes a date.
 * @param {Record<string, string>} f @param {string} schoolId
 */
export function vehicleBody(f, schoolId) {
  /** @type {Record<string, unknown>} */
  const b = { schoolId, registration: f.registration.trim(), description: f.description.trim(),
              kind: f.kind || "minibus", capacity: whole(f.capacity, 1, 80) };
  if (f.condition) b.condition = f.condition;
  if (f.nextServiceOn) b.nextServiceOn = f.nextServiceOn;
  if (f.insuranceExpiresOn) b.insuranceExpiresOn = f.insuranceExpiresOn;
  if (f.roadworthyExpiresOn) b.roadworthyExpiresOn = f.roadworthyExpiresOn;
  return b;
}

/**
 * What the Book a trip form is missing, before anything is sent. null when it can go.
 * Seats against the vehicle are NOT checked here: the database holds that rule
 * and says it in its own words, which a copy here could drift from.
 * @param {{ vehicleId?: string, departAt?: string, returnAt?: string, seatsTaken?: string }} f
 * @returns {string | null}
 */
export function tripProblem(f) {
  if (!f.vehicleId) return "Choose the vehicle.";
  if (!f.departAt || Number.isNaN(new Date(f.departAt).getTime())) return "Say when it leaves.";
  if (f.returnAt) {
    if (Number.isNaN(new Date(f.returnAt).getTime())) return "That return time is not a time.";
    if (new Date(f.returnAt) < new Date(f.departAt)) return "The return time is before the departure.";
  }
  if (String(f.seatsTaken ?? "").trim() !== "" && whole(f.seatsTaken, 0, 1000) === null) return "Seats taken must be a whole number, 0 or more.";
  return null;
}

/**
 * The body POST /api/matches/:id/trip takes. A date and time from the form, on
 * the school's clock, becomes an instant; the driver, the pick-up and the seats are left out
 * when empty.
 * @param {Record<string, string>} f
 */
export function tripBody(f) {
  /** @type {Record<string, unknown>} */
  const b = { vehicleId: f.vehicleId, departAt: instant(f.departAt) };
  if (f.driverId) b.driverId = f.driverId;
  if (f.returnAt) b.returnAt = instant(f.returnAt);
  if (f.pickup && f.pickup.trim()) b.pickup = f.pickup.trim();
  if (String(f.seatsTaken ?? "").trim() !== "") b.seatsTaken = Number(f.seatsTaken);
  return b;
}

/** An instant as a date-and-time box holds it, on the school's clock (no summer time there). @param {string | null | undefined} iso */
export const boxTime = (iso) => (iso ? new Date(new Date(iso).getTime() + 2 * 3600e3).toISOString().slice(0, 16) : "");
/** @param {string} box */
const instant = (box) => (box ? new Date(`${box}:00+02:00`).toISOString() : null);

/**
 * What a change to a booked trip sends: only what is different, so a box left
 * alone can't undo somebody else's change. Empty when nothing is.
 * @param {{ vehicleId: string, departAt: string, returnAt: string }} f
 * @param {{ vehicleId?: string | null, departAt?: string | null, returnAt?: string | null }} trip
 */
export function tripChange(f, trip) {
  /** @type {{ vehicleId?: string, departAt?: string | null, returnAt?: string | null }} */
  const b = {};
  if (f.vehicleId !== (trip.vehicleId ?? "")) b.vehicleId = f.vehicleId;
  if (f.departAt !== boxTime(trip.departAt)) b.departAt = instant(f.departAt);
  if (f.returnAt !== boxTime(trip.returnAt)) b.returnAt = instant(f.returnAt);
  return b;
}

/**
 * What a change will say and to whom, before it is made: who hears is
 * trip_change_told()'s rule (db/229), said here in the asker's words.
 * @param {ReturnType<typeof tripChange>} b
 * @param {{ departAt?: string | null, returnAt?: string | null, reg?: string | null, driverId?: string | null }} trip
 * @param {string | null | undefined} reg  the vehicle chosen
 */
export function tripChangeWords(b, trip, reg) {
  const when = (/** @type {string} */ v) => humanWhen(v).replace(/^To/, "to");
  const was = (/** @type {string | null | undefined} */ v) => (v ? ` (it was ${when(v)})` : "");
  const now = [
    b.departAt && `It leaves ${when(b.departAt)}${was(trip.departAt)}.`,
    b.returnAt !== undefined && `${b.returnAt ? `It is back ${when(b.returnAt)}` : "It has no time to be back yet"}${was(trip.returnAt)}.`,
    b.vehicleId !== undefined && `The vehicle is ${reg ?? "another one"}${trip.reg ? ` (it was ${trip.reg})` : ""}.`,
  ].filter(Boolean).join(" ");
  const timed = b.departAt !== undefined || b.returnAt !== undefined;
  const told = timed
    ? `The side's families, its boys and its staff are told once of the new time${trip.driverId ? ", and so is the driver" : ""}.`
    : trip.driverId ? "Only the driver is told." : "No driver is named, so nobody is told.";
  return `${now} ${told}`;
}

/**
 * What calling a bus off, or putting it back on, will do and whom it tells.
 * @param {boolean} off
 * @param {{ departAt?: string | null, driverId?: string | null }} trip
 */
export function tripOffWords(off, trip) {
  const when = trip.departAt ? ` ${off ? "It was to leave" : "It leaves"} ${humanWhen(trip.departAt).replace(/^To/, "to")}.` : "";
  const told = `The side's families, its boys and its staff are told once${trip.driverId ? ", and so is the driver" : ""}.`;
  return off ? `Call this bus off?${when} ${told} It can be put back on.` : `Put this bus back on?${when} ${told}`;
}

/** What was typed as the time a bus is back, as an instant. @param {string} box */
export const returnInstant = (box) => instant(box);

/**
 * May the return time still be moved: the bus has left, and it is not yet six hours
 * after it was due (twelve and six from leaving, where no time was given). The
 * server decides (trip_return_set(), db/229).
 * @param {{ departedAt?: string | null, returnAt?: string | null, state?: string }} trip @param {number} now
 */
export function returnOpen(trip, now) {
  if (!trip.departedAt || trip.state === "cancelled") return false;
  const left = new Date(trip.departedAt).getTime();
  return now <= Math.max(left, trip.returnAt ? new Date(trip.returnAt).getTime() : left + 12 * 3600e3) + 6 * 3600e3;
}

/**
 * Was due to leave yesterday, nobody said it left, and it may still be out: before it was due back, or twelve
 * hours from leaving where no time was given. It stays on the driver's Today past midnight, so he can still say
 * "We've left" (trip_mark() asks no date). Who may read the trip is unchanged.
 * @param {{ departAt?: string | null, departedAt?: string | null, returnAt?: string | null, state?: string }} trip @param {number} now
 */
export function stillToLeave(trip, now) {
  if (trip.state !== "scheduled" || trip.departedAt || !trip.departAt) return false;
  if (saDate(trip.departAt) !== saDate(new Date(now - 24 * 3600e3).toISOString())) return false;
  return now < (trip.returnAt ? new Date(trip.returnAt).getTime() : new Date(trip.departAt).getTime() + 12 * 3600e3);
}

/**
 * The question asked before a new return time is sent, or what is wrong with it.
 * @param {string} box @param {{ returnAt?: string | null }} trip @param {number} now
 * @returns {{ problem?: string, text?: string }}
 */
export function returnAsk(box, trip, now) {
  const at = box ? new Date(`${box}:00+02:00`).getTime() : NaN;
  if (Number.isNaN(at)) return { problem: "Say when the bus is back." };
  if (box === boxTime(trip.returnAt)) return { problem: "That is the time it has now." };
  if (at <= now) return { problem: "That time has passed. Give a time still to come." };
  const when = (/** @type {string} */ v) => humanWhen(v).replace(/^To/, "to");
  return { text: `The bus is back ${when(new Date(at).toISOString())}${trip.returnAt ? `, it was ${when(trip.returnAt)}` : ""}? The side's families, its boys and its staff are told once.` };
}

/**
 * A fixture, in a line: the sides and the day. Sides, never a person.
 * @param {{ homeLabel?: string | null, homeTeam?: string | null, awayLabel?: string | null, awayTeam?: string | null, date?: string | null, time?: string | null }} m
 */
export function fixtureLine(m) {
  const home = m.homeLabel || m.homeTeam || "Home";
  const away = m.awayLabel || m.awayTeam || "an opponent to be named";
  return `${home} v ${away}${m.date ? ` · ${humanWhen(m.date, m.time)}` : ""}`;
}

/**
 * Upcoming fixtures with no bus yet, split by whose they are to book:
 * `bookable` where a school the caller holds transport.manage at is the host,
 * `elsewhere` where another school hosts, and only that school may.
 * @param {{ matches: any[], trips: any[], mySchools: string[] }} a
 */
export function unbookedFixtures({ matches, trips, mySchools }) {
  const withTrip = new Set((trips ?? []).filter((t) => t.state !== "cancelled").map((t) => t.matchId));
  const open = (matches ?? []).filter((m) => m.status === "upcoming" && kindOf(m) === "upcoming" && !withTrip.has(m.id));
  const mine = new Set(mySchools);
  // The soonest first: today's bus is the one still missing.
  open.sort((a, b) => String(a.startsAt ?? "").localeCompare(String(b.startsAt ?? "")));
  return {
    bookable: open.filter((m) => m.schoolId && mine.has(m.schoolId)),
    elsewhere: open.filter((m) => !m.schoolId || !mine.has(m.schoolId)),
  };
}

/**
 * The vehicles that can be named on a fixture: its host school's own, in
 * service. Cover and seats are not filtered: the database refuses a lapsed one
 * and says why.
 * @param {any[]} vehicles @param {string} hostSchool
 */
export function vehiclesFor(vehicles, hostSchool) {
  return (vehicles ?? []).filter((v) => v.school === hostSchool && v.active);
}

/**
 * The drivers who can be named on a trip: the host school's, from the
 * `school_drivers` read (db/229), which gives whoever books its buses the live
 * ones by id and name. This only narrows what was read: it grants nothing, and
 * the trip's own policy decides what is written.
 * @param {{ id: string, name: string, school?: string | null }[]} users
 * @param {string | null | undefined} hostSchool
 */
export function driversFor(users, hostSchool) {
  return (users ?? []).filter((u) => !hostSchool || u.school === hostSchool)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

/**
 * One vehicle in a pick list: what it is, how many it seats, and what the
 * register says about its cover, so a lapse is seen before the booking.
 * @param {{ reg: string, description?: string | null, capacity?: number | null, coverState?: string | null }} v
 */
export function vehicleLabel(v) {
  const cover = v.coverState === "expired" ? "cover has lapsed" : v.coverState === "expiring" ? "cover ends soon"
    : v.coverState === "unknown" ? "cover not recorded" : "cover current";
  return `${v.reg}${v.description ? `, ${v.description}` : ""} · ${v.capacity ?? "?"} seats · ${cover}`;
}

/**
 * The sentence for a refusal or a failure, and which of the two it is. Nothing
 * was changed either way; the form keeps what was typed.
 *
 * @param {any} e  an ApiError, or whatever was thrown
 * @returns {{ kind: "refused" | "failed", text: string }}
 */
export function transportWords(e) {
  const code = e?.code;
  const status = e?.status;
  if (status === undefined || status === null) {
    return { kind: "failed", text: "Could not reach SCRBRD. Check your connection and try again. Nothing was changed." };
  }
  if (status === 401) return { kind: "refused", text: "Your session has ended. Sign in again. Nothing was changed." };
  if (code === "invalid_trip") {
    const d = String(e?.detail ?? "");
    if (/trip_returns_after_departure/.test(d)) return { kind: "refused", text: "The return time is before the departure. Nothing was changed." };
    if (/trip_arrives_after_departing/.test(d)) return { kind: "refused", text: "That trip is not in an order the register allows. Nothing was changed." };
    return { kind: "refused", text: d ? `The trip was refused: ${d.replace(/[.\s]+$/, "")}. Nothing was changed.` : "The trip was refused. Nothing was changed." };
  }
  const REFUSED = {
    not_permitted: "You may not do this. A trip belongs to the school hosting the fixture, so only that school's transport office books it, and only people who plan transport may. Nothing was changed.",
    vehicle_already_on_this_fixture: "That vehicle is already booked for this fixture. If its trip was called off, put it back on below, or choose another vehicle. Nothing was changed.",
    no_such_match_or_vehicle: "The fixture or the vehicle could not be found. Reload the page and try again. Nothing was changed.",
    school_required: "No school was named for the vehicle. Reload the page and try again. Nothing was changed.",
    registration_required: "Give the registration. Nothing was changed.",
    description_required: "Describe the vehicle. Nothing was changed.",
    capacity_invalid: "Seats must be a whole number from 1 to 80. Nothing was changed.",
    kind_invalid: "Choose bus, minibus, van or car. Nothing was changed.",
    condition_invalid: "Choose one of the conditions on the list. Nothing was changed.",
    driver_not_offered: "He is not one of this school's drivers now. Reload the page and choose again. Nothing was changed.",
    not_at_present: `${NOT_AT_PRESENT} Choose another driver. Nothing was changed.`,
    already_departed: "The bus has left, so this trip can't be changed. Nothing was changed.",
    time_invalid: "That is not a time. Nothing was changed.",
    nothing_to_change: "Nothing is different from what is booked. Nothing was changed.",
    vehicle_required: "Choose the vehicle. Nothing was changed.",
    trip_cancelled: "That trip was called off. Nothing was changed.",
    trip_is_on: "That bus is on already. Nothing was changed.",
    off_invalid: "Say whether the bus is off or on. Nothing was changed.",
    not_departed: "The bus hasn't left yet, so its times are changed on the booking. Nothing was changed.",
    already_back: "That trip is over, so its return time stays as it is. Nothing was changed.",
    already_arrived: "This bus is already marked as in. Nothing was changed.",
    not_this_driver: "Only that bus's driver, or whoever books it, may do this. Nothing was changed.",
    return_has_passed: "That time has passed. Give a time still to come. Nothing was changed.",
    return_before_leaving: "The return time is before the departure. Nothing was changed.",
    return_too_far: "That is more than a day later. Check the day. Nothing was changed.",
    no_such_trip: "That trip could not be found. Reload the page and try again. Nothing was changed.",
    seats_invalid: "Seats taken must be a whole number, 0 or more. Nothing was changed.",
    date_must_be_yyyy_mm_dd: "A date must be a real date. Nothing was changed.",
  };
  if (code && Object.hasOwn(REFUSED, code)) return { kind: "refused", text: REFUSED[/** @type {keyof typeof REFUSED} */ (code)] };
  return { kind: "failed", text: `That did not go through (${code || `HTTP ${status}`}). Nothing was changed.` };
}
