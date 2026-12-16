import { choiceFromTransport } from "../../components/rsvp/model";
import { tours as tourCatalog } from "../../data/tours";
import {
  compareMembers,
  type ActivitySignup,
  type AdminHousehold,
  type AdminRsvp,
  type AdminTourReservation,
  type AgeGroup,
  type GuestKind,
  type GuestSide,
} from "../../lib/sheets";
import type { Contribution, DietaryNeed, FoodMain, FoodSide, RsvpChild, RsvpPerson } from "../../types";


export type ReplyState = "waiting" | "coming" | "declined";

export type DeskHousehold = {
  household: AdminHousehold;
  rsvp: AdminRsvp | null;
  contributions: Contribution[];
  tours: AdminTourReservation[];
  activities: ActivitySignup[];
  missingEmail: boolean;
  reply: ReplyState;
  /** Said yes by message, no RSVP yet. Only while there is no reply: a real reply always wins. */
  promised: boolean;
  paymentPending: boolean;
};

export const TOUR_COLUMNS = tourCatalog.map((tour) => ({ id: tour.id, label: tour.title }));

export const ACTIVITY_COLUMNS = [
  {
    id: "volleyball",
    label: "Volleyball",
    matches: (item: ActivitySignup) => /volley/i.test(`${item.activityKey} ${item.activityName}`),
  },
  {
    id: "yoga",
    label: "Yoga",
    matches: (item: ActivitySignup) => /yoga/i.test(`${item.activityKey} ${item.activityName}`),
  },
] as const;

export type ActivityColumnId = (typeof ACTIVITY_COLUMNS)[number]["id"];

const FOOD: Record<FoodMain, string> = {
  meat: "Carne",
  fish: "Salmón",
  both: "Ambos",
  none: "Sin preferencia",
  kids: "Niños",
};

const SIDE: Record<FoodSide, string> = {
  pasta: "Pasta",
  rice: "Risotto de champiñones",
  both: "Ambos",
  none: "Sin preferencia",
};

const DIET: Record<DietaryNeed, string> = {
  none: "Ninguna",
  vegetarian: "Vegetariano",
  vegan: "Vegano",
  glutenFree: "Sin gluten",
  dairyFree: "Sin lácteos",
  other: "Otro",
};

const BUS = {
  there: "Ida",
  back: "Regreso",
  both: "Ida y vuelta",
  none: "Aún no lo sé",
} as const;

export function buildDesk(
  households: AdminHousehold[],
  rsvps: AdminRsvp[],
  contributions: Contribution[],
  tours: AdminTourReservation[],
  signups: ActivitySignup[] = [],
): DeskHousehold[] {
  const rsvpByHousehold = new Map(rsvps.map((row) => [row.householdId, row]));
  return households
    .map((household) => {
      const rsvp = rsvpByHousehold.get(household.id) ?? null;
      const ownContributions = contributions.filter((row) => row.guestId === household.id);
      const ownTours = tours.filter((row) => row.householdId === household.id);
      const activities = signups.filter((row) => row.guestId === household.id);
      const missingEmail = household.members.some(
        (member) => !member.email.trim() && member.ageGroup !== "baby" && member.ageGroup !== "kid",
      );
      const reply: ReplyState = !rsvp ? "waiting" : rsvp.attending ? "coming" : "declined";
      const paymentPending =
        ownContributions.some((row) => row.status === "pending") ||
        ownTours.some((row) => row.paymentStatus === "Pendiente");
      return {
        household,
        rsvp,
        contributions: ownContributions,
        tours: ownTours,
        activities,
        missingEmail,
        reply,
        promised: reply === "waiting" && Boolean(household.messageConfirmedAt),
        paymentPending,
      };
    })
    .sort((a, b) => sortName(a).localeCompare(sortName(b), "es"));
}

export function sortName(row: DeskHousehold) {
  const named = [...row.household.members].sort(compareMembers).find((member) => member.fullName.trim());
  return named?.fullName || row.household.displayName;
}

export type Headcount = { people: number; babies: number };

export function memberHeadcount(
  rows: DeskHousehold[],
  include: (row: DeskHousehold, member: AdminHousehold["members"][number]) => boolean = () => true,
): Headcount {
  let people = 0;
  let babies = 0;
  for (const row of rows) {
    for (const member of row.household.members) {
      if (!include(row, member)) continue;
      if (member.ageGroup === "baby") babies += 1;
      else people += 1;
    }
  }
  return { people, babies };
}

export function headsOf(count: Headcount) {
  return count.people + count.babies;
}

export function formatHeads(count: Headcount) {
  return count.babies > 0 ? `${count.people} +${count.babies}` : String(count.people);
}

export type AgeHeads = { adults: number; teens: number; kids: number; babies: number };

export function ageHeadcount(rows: DeskHousehold[], include: (row: DeskHousehold) => boolean): AgeHeads {
  const count: AgeHeads = { adults: 0, teens: 0, kids: 0, babies: 0 };
  for (const row of rows) {
    if (!include(row)) continue;
    for (const member of row.household.members) {
      if (member.ageGroup === "baby") count.babies += 1;
      else if (member.ageGroup === "kid") count.kids += 1;
      else if (member.ageGroup === "teen") count.teens += 1;
      else count.adults += 1;
    }
  }
  return count;
}

function ageWord(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function formatAgeHeads(count: AgeHeads) {
  const parts = [
    ageWord(count.adults, "adulto", "adultos"),
    ageWord(count.kids, "niño", "niños"),
    ageWord(count.babies, "bebé", "bebés"),
  ];
  if (count.teens > 0) parts.splice(1, 0, ageWord(count.teens, "adolescente", "adolescentes"));
  return parts.join(" · ");
}

// Combinable filters for the guest list. Choosing several answers inside one group means
// "any of these" (Vienen or Sin respuesta); different groups must all match (Enviada and Vienen).
// "Con niños" / "Sin niños" only match invitations that said they are coming.
export type FacetId = "invite" | "reply" | "side" | "kind" | "kids" | "hotel";
export type Facets = Record<FacetId, string[]>;

export const NO_FACETS: Facets = { invite: [], reply: [], side: [], kind: [], kids: [], hotel: [] };

export function facetCount(facets: Facets) {
  return Object.values(facets).reduce((sum, values) => sum + values.length, 0);
}

// How an invitation counts in the cards, the donuts and the "Vienen" / "Sin respuesta" filters:
// someone who confirmed by message counts as coming even before the RSVP is in. "Confirmó por
// mensaje" is a separate filter that picks out just those invitations.
export function statState(row: DeskHousehold): ReplyState {
  return row.promised ? "coming" : row.reply;
}

export function matchesFacets(row: DeskHousehold, facets: Facets, ctx: { inviteSent: boolean; lodging: string }) {
  const any = (id: FacetId, test: (value: string) => boolean) => facets[id].length === 0 || facets[id].some(test);
  return (
    any("invite", (value) => (value === "sent") === ctx.inviteSent) &&
    any("reply", (value) => (value === "promised" ? row.promised : statState(row) === value)) &&
    any("side", (value) => (row.household.side ?? "none") === value) &&
    any("kind", (value) => (row.household.kind ?? "none") === value) &&
    any("kids", (value) => row.reply === "coming" && ((row.rsvp?.children.length ?? 0) > 0) === (value === "yes")) &&
    any("hotel", (value) => (ctx.lodging || "none") === value)
  );
}

export const AGE_OPTIONS: { id: AgeGroup; label: string }[] = [
  { id: "baby", label: "Bebé" },
  { id: "kid", label: "Niño" },
  { id: "teen", label: "Adolescente" },
  { id: "adult", label: "Adulto" },
];

export function ageLabel(group: AgeGroup) {
  return AGE_OPTIONS.find((option) => option.id === group)?.label ?? "Adulto";
}

export type DeskGuest = {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  openSeat: boolean;
  ageGroup: AgeGroup | null;
  isPrimary: boolean;
};

export function deskGuests(row: DeskHousehold): DeskGuest[] {
  const guests: DeskGuest[] = [...row.household.members].sort(compareMembers).map((member) => ({
    id: member.id,
    fullName: member.fullName,
    email: member.email,
    phone: member.phone,
    openSeat: false,
    ageGroup: member.ageGroup,
    isPrimary: member.isPrimary,
  }));
  const claimed = (name: string) => guests.some((guest) => namesMatch(guest.fullName, name));

  if (row.rsvp?.attending) {
    row.rsvp.people.forEach((person, index) => {
      const name = person.name.trim();
      if (!name || claimed(name)) return;
      guests.push({ id: `rsvp-${row.household.id}-${index}`, fullName: name, email: "", phone: "", openSeat: true, ageGroup: null, isPrimary: false });
    });
  }

  const limit = Math.max(row.household.guestLimit, guests.length);
  const namedPair = row.household.displayName
    .split(/\s*&\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (namedPair.length > 1) {
    for (const name of namedPair) {
      if (claimed(name) || guests.length >= limit) continue;
      guests.push({ id: `seat-${row.household.id}-${fold(name)}`, fullName: name, email: "", phone: "", openSeat: true, ageGroup: null, isPrimary: false });
    }
  }

  let seat = 1;
  while (guests.length < row.household.guestLimit) {
    guests.push({ id: `seat-${row.household.id}-${seat}`, fullName: "Cupo libre", email: "", phone: "", openSeat: true, ageGroup: null, isPrimary: false });
    seat += 1;
  }
  return guests;
}

export function matchesQuery(row: DeskHousehold, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  const people = row.rsvp?.people.map((person) => person.name) ?? [];
  const haystack = [
    row.household.displayName,
    row.household.legacyCode,
    ...deskGuests(row).flatMap((guest) => [guest.fullName, guest.email, guest.phone]),
    ...people,
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(term);
}

function fold(value: string) {
  return value
    .trim()
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

function namesMatch(a: string, b: string) {
  const left = fold(a);
  const right = fold(b);
  if (!left || !right) return false;
  if (left === right) return true;
  const leftFirst = left.split(/\s+/)[0] ?? "";
  const rightFirst = right.split(/\s+/)[0] ?? "";
  if (leftFirst.length >= 3 && (leftFirst === right || leftFirst === rightFirst)) return true;
  if (rightFirst.length >= 3 && rightFirst === left) return true;
  const [shorter, longer] = left.length <= right.length ? [left, right] : [right, left];
  if (shorter.length < 4) return false;
  return longer.split(/\s+/).some((part) => part.startsWith(shorter));
}

export function rsvpPersonFor(row: DeskHousehold, guestName: string): RsvpPerson | null {
  if (!row.rsvp?.attending) return null;
  const people = row.rsvp.people;
  const match = people.find((person) => namesMatch(person.name, guestName));
  if (match) return match;
  const onlyMember = row.household.members.length === 1 ? row.household.members[0] : null;
  if (onlyMember && people.length === 1 && namesMatch(onlyMember.fullName, guestName)) return people[0];
  return null;
}

export function memberReply(row: DeskHousehold, memberName: string): ReplyState {
  if (!row.rsvp) return "waiting";
  if (!row.rsvp.attending) return "declined";
  return rsvpPersonFor(row, memberName) ? "coming" : "waiting";
}

export function guestNote(row: DeskHousehold, guestName: string) {
  const person = rsvpPersonFor(row, guestName);
  const own = person?.note?.trim() ?? "";
  if (own) return own;
  const people = row.rsvp?.people ?? [];
  if (people.some((item) => item.note?.trim())) return "—";
  const legacy = [row.rsvp?.danceSong, row.rsvp?.message].map((part) => part?.trim() ?? "").filter(Boolean).join(" · ");
  const first = people.find((item) => item.name.trim());
  if (legacy && first && namesMatch(first.name, guestName)) return legacy;
  return "—";
}

export function personPlan(person: RsvpPerson | null) {
  if (!person) return "—";
  const parts = [person.events.welcomeDinner ? "Bienvenida" : null, person.events.weddingDay ? "Boda" : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

export function personFood(person: RsvpPerson | null) {
  const main = person?.food.mainPreference;
  if (!main) return "—";
  const side = main === "kids" ? null : person?.food.sidePreference;
  if (!side) return FOOD[main];
  return `${FOOD[main]} · ${SIDE[side]}`;
}

export function personDiet(person: RsvpPerson | null) {
  const needs = person?.food.dietaryRequirements ?? [];
  if (!needs.length) return "—";
  return needs
    .map((need) => {
      if (need !== "other") return DIET[need];
      const detail = person?.food.dietaryOther.trim() ?? "";
      return detail ? `Otro: ${detail}` : DIET.other;
    })
    .join(", ");
}

export function busLabel(people: RsvpPerson[]) {
  const person = people.find((item) => item.transportation);
  if (!person) return "—";
  return BUS[choiceFromTransport(person.transportation)];
}

export function childrenLabel(children: RsvpChild[]) {
  if (!children.length) return "—";
  return children
    .map((child) => {
      const name = child.name.trim() || "Sin nombre";
      const age = child.age == null ? "" : String(child.age);
      const notes = child.allergiesOrSpecialMeal.trim();
      return [name, age, notes].filter(Boolean).join(" · ");
    })
    .join("; ");
}

export function replyLabelOf(row: DeskHousehold) {
  return row.promised ? PROMISED_LABEL : replyLabel(row.reply);
}

export const PROMISED_LABEL = "Confirmó por mensaje";

// The Respuesta dropdown in the guest list. Four answers, but only the changes that cannot lose
// anything are offered: with no reply yet you can mark "por mensaje" or "No vienen" (the real
// "Vienen" is the guest's own RSVP); a reply flips between Vienen and No vienen and keeps its
// details; going back to "no reply" would delete a reply, which stays in the drawer.
export type ReplyChoice = "coming" | "promised" | "waiting" | "declined";

export const REPLY_CHOICES: { id: ReplyChoice; label: string }[] = [
  { id: "coming", label: "Vienen" },
  { id: "promised", label: PROMISED_LABEL },
  { id: "waiting", label: "Sin respuesta" },
  { id: "declined", label: "No vienen" },
];

export function replyChoiceOf(row: DeskHousehold): ReplyChoice {
  return row.promised ? "promised" : row.reply;
}

export function replyChoiceAllowed(row: DeskHousehold): Record<ReplyChoice, boolean> {
  if (!row.rsvp) return { coming: false, promised: true, waiting: true, declined: true };
  if (row.rsvp.attending) return { coming: true, promised: false, waiting: false, declined: true };
  const hasDetails = row.rsvp.people.length > 0 || row.rsvp.children.length > 0;
  return { coming: true, promised: !hasDetails, waiting: !hasDetails, declined: true };
}

export function replyLabel(reply: ReplyState) {
  if (reply === "coming") return "Viene";
  if (reply === "declined") return "No viene";
  return "Sin respuesta";
}

export function whoLabel(row: DeskHousehold) {
  if (!row.rsvp || !row.rsvp.attending) return "—";
  const names = row.rsvp.people.map((person) => person.name.trim()).filter(Boolean);
  return names.length ? names.join(", ") : "—";
}

export function planLabel(people: RsvpPerson[]) {
  if (!people.length) return "—";
  const welcome = people.some((person) => person.events.welcomeDinner);
  const day = people.some((person) => person.events.weddingDay);
  const parts = [welcome ? "Bienvenida" : null, day ? "Boda" : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

export function noteLabel(row: DeskHousehold) {
  if (!row.rsvp) return "—";
  const parts = [row.rsvp.danceSong.trim(), row.rsvp.message.trim()].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

const PAYMENT: Record<Contribution["method"], string> = {
  clp: "CLP",
  cad: "Interac",
  zelle: "Zelle",
  wise: "Wise",
  eur: "EUR",
};

export function paymentMethodLabel(method: Contribution["method"]) {
  return PAYMENT[method] ?? method;
}

function peopleCount(count: number, singular: string, plural: string) {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function giftLabel(items: Contribution[]) {
  if (!items.length) return "—";
  return items
    .map((item) => {
      const status = item.status === "pending" ? "Pendiente" : item.status === "confirmed" ? "Confirmado" : "Cancelado";
      const dedication = item.dedication.trim();
      return [status, paymentMethodLabel(item.method), dedication].filter(Boolean).join(" · ");
    })
    .join("; ");
}

export function tourCell(items: AdminTourReservation[], tourId: string) {
  const rows = items.filter((item) => item.tourId === tourId);
  if (!rows.length) return "—";
  const quantity = rows.reduce((sum, item) => sum + item.quantity, 0);
  const children = rows.reduce((sum, item) => sum + item.childrenCount, 0);
  const pending = rows.some((item) => item.paymentStatus !== "Pagado");
  return `${quantity} · ${peopleCount(children, "niño", "niños")} · ${pending ? "Pendiente" : "Pagado"}`;
}

export function activityCell(items: ActivitySignup[], id: ActivityColumnId) {
  const column = ACTIVITY_COLUMNS.find((item) => item.id === id);
  const signup = column ? items.find((item) => column.matches(item)) : undefined;
  if (!signup) return "—";
  const name = signup.guestName.trim();
  return name ? `${signup.quantity} · ${name}` : String(signup.quantity);
}

export function sideLabel(side: GuestSide | null) {
  if (side === "maru") return "Maru";
  if (side === "fer") return "Fer";
  return "";
}

export function kindLabel(kind: GuestKind | null) {
  if (kind === "familia") return "Familia";
  if (kind === "amigos") return "Amigos";
  return "";
}

/** "hoy", "ayer", "hace 3 días", a short date after two months, or "—" when nobody has reached out yet. */
export function reminderWhen(at: string, now: Date = new Date()) {
  if (!at) return "—";
  const then = new Date(at);
  if (Number.isNaN(then.getTime())) return "—";
  const day = (date: Date) => Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000);
  const days = Math.max(0, day(now) - day(then));
  const when =
    days === 0
      ? "hoy"
      : days === 1
        ? "ayer"
        : days <= 60
          ? `hace ${days} días`
          : then.toLocaleDateString("es", { day: "numeric", month: "short" });
  return when;
}

/** "hoy · Fer", "hace 3 días · Gera", or "—" when nobody has reached out yet. */
export function reminderLabel(at: string, by: string, now: Date = new Date()) {
  const when = reminderWhen(at, now);
  return at && by && when !== "—" ? `${when} · ${by}` : when;
}

export const EXPORT_HEADERS = [
  "Invitación",
  "Código",
  "Persona",
  "Email",
  "Teléfono",
  "Edad",
  "Lado",
  "Tipo",
  "Invitación enviada",
  "Último recordatorio",
  "Hotel",
  "Respuesta",
  "Plan",
  "Bus",
  "Comida",
  "Dieta",
  "Nota",
  "Niños",
  "Regalos",
  ...TOUR_COLUMNS.map((tour) => tour.label),
  ...ACTIVITY_COLUMNS.map((activity) => activity.label),
];

export function guestExportRow(input: {
  invitation: string;
  sent: boolean;
  hotel: string;
  row: DeskHousehold;
  guest: DeskGuest;
}) {
  const { invitation, sent, hotel, row, guest } = input;
  const person = rsvpPersonFor(row, guest.fullName);
  return [
    invitation,
    row.household.legacyCode,
    guest.fullName,
    guest.email,
    guest.phone,
    guest.ageGroup ? ageLabel(guest.ageGroup) : "",
    sideLabel(row.household.side),
    kindLabel(row.household.kind),
    sent ? "Enviada" : "Sin enviar",
    row.household.lastReminderAt
      ? `${row.household.lastReminderAt.slice(0, 10)}${row.household.lastReminderBy ? ` · ${row.household.lastReminderBy}` : ""}`
      : "",
    hotel,
    replyLabelOf(row),
    row.rsvp?.attending ? planLabel(row.rsvp.people) : "—",
    row.rsvp?.attending ? busLabel(row.rsvp.people) : "—",
    personFood(person),
    personDiet(person),
    guestNote(row, guest.fullName),
    row.rsvp?.attending ? childrenLabel(row.rsvp.children) : "—",
    giftLabel(row.contributions),
    ...TOUR_COLUMNS.map((tour) => tourCell(row.tours, tour.id)),
    ...ACTIVITY_COLUMNS.map((activity) => activityCell(row.activities, activity.id)),
  ];
}
