import { useEffect, useMemo, useState, type DragEvent } from "react";
import {
  bohemiaAddAccount,
  bohemiaLoad,
  bohemiaRemovePayment,
  bohemiaRenameAccount,
  bohemiaSavePayment,
  bohemiaSetRoom,
  type BohemiaAccount,
  type BohemiaPayment,
} from "../../lib/sheets";
import { toUsd } from "../../lib/money";
import type { Currency, PaymentSettings } from "../../types";
import { BohemiaPaymentDialog } from "./BohemiaPaymentDialog";
import { ageLabel, deskGuests, type DeskHousehold } from "./model";

// Rooms at Bohemia Beach. Capacity is counted in people, never in invitations.
type Room = { id: string; name: string; capacity: number; group: "hut" | "dorm" };

// Only the label changes for these two; the ids saved in the database stay the same.
const MINI_HUTS = new Set([9, 11]);

const ROOMS: Room[] = [
  ...Array.from({ length: 12 }, (_, index) => ({
    id: `hut-${index + 1}`,
    name: `Beach Hut ${index + 1}${MINI_HUTS.has(index + 1) ? " (mini)" : ""}`,
    capacity: 2,
    group: "hut" as const,
  })),
  { id: "dorm-r", name: "Deluxe Dorm R", capacity: 8, group: "dorm" },
  { id: "dorm-l", name: "Deluxe Dorm L", capacity: 8, group: "dorm" },
  { id: "jungle-deck", name: "Jungle Deck", capacity: 8, group: "dorm" },
  { id: "miradorm", name: "Miradorm", capacity: 8, group: "dorm" },
];

const SIDE_COLORS: Record<string, string> = { fer: "#457143", maru: "#e86a5b" };
type Assignments = Record<string, string>;

type Stay = {
  id: string;
  name: string;
  people: number;
  babies: number;
  /** Everyone in the invitation, so a card shows who is in it. */
  names: { name: string; age: string | null }[];
  side: string | null;
  waiting: boolean;
  /** Said yes by message, RSVP still missing. */
  promised: boolean;
  /** Said yes. */
  coming: boolean;
  /** Said no. Takes no place, but stays on the plan until someone frees the room. */
  declined: boolean;
};

function PersonGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="5" r="2.6" />
      <path d="M3 14c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2" />
    </svg>
  );
}

const ACCOUNT_COLORS = ["#0f766e", "#7c3aed", "#2563eb", "#d97706", "#db2777", "#0891b2", "#65a30d"];

function formatAmount(value: number) {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function CoinGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="6" />
      <path d="M9.8 6.2C9.4 5.6 8.8 5.3 8 5.3c-1 0-1.7.5-1.7 1.2 0 1.8 3.6.8 3.6 2.6 0 .8-.8 1.4-1.9 1.4-.8 0-1.5-.3-1.9-1M8 4v1.3M8 10.7V12" />
    </svg>
  );
}

function ClockGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.8" />
      <path d="M8 4.8V8l2.2 1.4" />
    </svg>
  );
}

export function AdminRooms({
  desk,
  lodgingOf,
  nameOf,
  settings,
  readOnly = false,
}: {
  desk: DeskHousehold[];
  /** The hotel an invitation is staying at ("bohemia", "gaelia", ...). */
  lodgingOf: (row: DeskHousehold) => string;
  nameOf: (row: DeskHousehold) => string;
  /** Exchange rates, to add up payments made in different currencies. */
  settings: PaymentSettings;
  /** The planner: can look at the plan but not change it, and never sees payments. */
  readOnly?: boolean;
}) {
  const [assignments, setAssignments] = useState<Assignments>({});
  const [payments, setPayments] = useState<Record<string, BohemiaPayment>>({});
  const [accounts, setAccounts] = useState<BohemiaAccount[]>([]);
  /** The invitation whose payment dialog is open. */
  const [paying, setPaying] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overRoom, setOverRoom] = useState<string | null>(null);
  /** A room that just refused a card because it does not fit. */
  const [refused, setRefused] = useState<string | null>(null);

  // Everyone staying at Bohemia.
  const allStays = useMemo<Stay[]>(
    () =>
      desk
        .filter((row) => lodgingOf(row) === "bohemia")
        .map((row) => {
          const guests = deskGuests(row);
          const babies = guests.filter((guest) => guest.ageGroup === "baby").length;
          return {
            id: row.household.id,
            name: nameOf(row),
            people: row.reply === "declined" ? 0 : guests.length - babies,
            babies,
            names: guests.map((guest) => ({
              name: guest.fullName,
              age: guest.ageGroup && guest.ageGroup !== "adult" ? ageLabel(guest.ageGroup) : null,
            })),
            side: row.household.side,
            waiting: row.reply === "waiting",
            promised: row.promised,
            coming: row.reply === "coming",
            declined: row.reply === "declined",
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "es")),
    [desk, lodgingOf, nameOf],
  );

  // An assignment only counts while its invitation still stays at Bohemia and its room exists.
  const roomOf = useMemo(() => {
    const ids = new Set(allStays.map((stay) => stay.id));
    const rooms = new Set(ROOMS.map((room) => room.id));
    const valid: Assignments = {};
    for (const [household, room] of Object.entries(assignments)) {
      if (ids.has(household) && rooms.has(room)) valid[household] = room;
    }
    return valid;
  }, [assignments, allStays]);

  // Someone who cancels leaves the pool, but stays in their room (in red) until the room is freed.
  const stays = useMemo(() => allStays.filter((stay) => !stay.declined || roomOf[stay.id]), [allStays, roomOf]);

  useEffect(() => {
    let alive = true;
    bohemiaLoad(!readOnly)
      .then((plan) => {
        if (!alive) return;
        setAssignments(plan.rooms);
        setPayments(plan.payments);
        setAccounts(plan.accounts);
        setLoaded(true);
      })
      .catch(() => alive && setProblem("No se pudo cargar el plan de habitaciones."));
    return () => {
      alive = false;
    };
  }, [readOnly]);

  function saved(task: Promise<void>, undo: () => void) {
    setProblem("");
    task.catch(() => {
      undo();
      setProblem("No se pudo guardar el cambio. Se deshizo.");
    });
  }

  async function savePayment(household: string, payment: BohemiaPayment) {
    await bohemiaSavePayment(household, payment);
    setPayments((current) => ({ ...current, [household]: payment }));
  }

  async function removePayment(household: string) {
    await bohemiaRemovePayment(household);
    setPayments((current) => {
      const next = { ...current };
      delete next[household];
      return next;
    });
  }

  async function addAccount(name: string) {
    const created = await bohemiaAddAccount(name);
    setAccounts((current) => [...current, created]);
    return created;
  }

  async function renameAccount(id: string, name: string) {
    await bohemiaRenameAccount(id, name);
    setAccounts((current) => current.map((account) => (account.id === id ? { ...account, name: name.trim() } : account)));
  }

  function place(household: string, room: string | null) {
    setPicked(null);
    setDragging(null);
    setOverRoom(null);
    if (readOnly || (roomOf[household] ?? null) === room) return;
    if (room) {
      // Only what fits goes in. A card that doesn't fit stays exactly where it was.
      const target = ROOMS.find((item) => item.id === room);
      const moving = allStays.find((stay) => stay.id === household);
      const taken = allStays.filter((stay) => roomOf[stay.id] === room).reduce((sum, stay) => sum + stay.people, 0);
      if (target && moving && taken + moving.people > target.capacity) {
        const free = Math.max(0, target.capacity - taken);
        setProblem(`${moving.name} (${moving.people}) no cabe en ${target.name}: ${free === 1 ? "queda 1 lugar" : `quedan ${free} lugares`}.`);
        setRefused(room);
        window.setTimeout(() => setRefused((current) => (current === room ? null : current)), 700);
        return;
      }
    }
    const before = assignments[household];
    const restore = () =>
      setAssignments((current) => {
        const next = { ...current };
        if (before) next[household] = before;
        else delete next[household];
        return next;
      });
    setAssignments((current) => {
      const next = { ...current };
      if (room) next[household] = room;
      else delete next[household];
      return next;
    });
    saved(bohemiaSetRoom(household, room), restore);
  }

  const byRoom = (roomId: string) => stays.filter((stay) => roomOf[stay.id] === roomId);
  const unplaced = stays.filter((stay) => !roomOf[stay.id]);
  const totalPeople = stays.reduce((sum, stay) => sum + stay.people, 0);
  const unplacedPeople = unplaced.reduce((sum, stay) => sum + stay.people, 0);
  const totalCapacity = ROOMS.reduce((sum, room) => sum + room.capacity, 0);
  const overRooms = ROOMS.filter((room) => byRoom(room.id).reduce((sum, stay) => sum + stay.people, 0) > room.capacity);

  function dropOn(event: DragEvent, room: string | null) {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain") || dragging;
    if (id && stays.some((stay) => stay.id === id)) place(id, room);
    else {
      setDragging(null);
      setOverRoom(null);
    }
  }

  const accountName = (id: string) => accounts.find((account) => account.id === id)?.name ?? "";

  // Money received so far, grouped by where it is, added up in USD.
  const money = useMemo(() => {
    const parts = new Map<string, { key: string; name: string; usd: number; native: Map<Currency, number>; color: string }>();
    let withoutAmount = 0;
    for (const payment of Object.values(payments)) {
      if (payment.amount == null) {
        withoutAmount += 1;
        continue;
      }
      const index = payment.accountId ? accounts.findIndex((account) => account.id === payment.accountId) : -1;
      const key = index >= 0 ? payment.accountId! : "none";
      const part = parts.get(key) ?? {
        key,
        name: index >= 0 ? accounts[index].name : "Sin cuenta",
        usd: 0,
        native: new Map<Currency, number>(),
        color: index >= 0 ? ACCOUNT_COLORS[index % ACCOUNT_COLORS.length] : "#a1a1aa",
      };
      part.usd += toUsd(payment.amount, payment.currency, settings);
      part.native.set(payment.currency, (part.native.get(payment.currency) ?? 0) + payment.amount);
      parts.set(key, part);
    }
    const list = [...parts.values()].sort((a, b) => b.usd - a.usd);
    return { list, total: list.reduce((sum, part) => sum + part.usd, 0), withoutAmount };
  }, [payments, accounts, settings]);

  function card(stay: Stay) {
    const payment = payments[stay.id];
    const isPaid = Boolean(payment);
    const color = stay.side ? SIDE_COLORS[stay.side] : "#d4d4d8";
    return (
      <div
        key={stay.id}
        className={`admin-hh-card${picked === stay.id ? " is-picked" : ""}${dragging === stay.id ? " is-dragging" : ""}${isPaid ? " is-paid" : ""}${stay.coming ? " is-coming" : ""}${stay.declined ? " is-declined" : ""}`}
        style={stay.coming && stay.side ? { borderColor: color } : undefined}
        draggable={!readOnly}
        role="button"
        tabIndex={0}
        aria-pressed={picked === stay.id}
        aria-label={`${stay.name}, ${stay.people} ${stay.people === 1 ? "persona" : "personas"}${stay.babies ? ` y ${stay.babies} ${stay.babies === 1 ? "bebé" : "bebés"}` : ""}`}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", stay.id);
          event.dataTransfer.effectAllowed = "move";
          setDragging(stay.id);
        }}
        onDragEnd={() => {
          setDragging(null);
          setOverRoom(null);
        }}
        onClick={(event) => {
          event.stopPropagation();
          if (readOnly) return;
          setPicked((current) => (current === stay.id ? null : stay.id));
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setPicked((current) => (current === stay.id ? null : stay.id));
          }
        }}
      >
        <i className={`admin-hh-side${stay.waiting ? " is-waiting" : ""}`} style={{ background: color }} aria-hidden="true" />
        <div className="admin-hh-main">
          <div className="admin-hh-head">
            <span className="admin-hh-name">{stay.name}</span>
            {stay.promised ? (
              <i className="admin-hh-promised" role="img" aria-label="Confirmó por mensaje" title="Confirmó por mensaje. Falta el RSVP.">
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M2.5 3.5h11v7h-6L4.5 13v-2.5h-2z" />
                  <path d="M5.8 7l1.6 1.6L10.4 5.6" />
                </svg>
              </i>
            ) : null}
            {stay.waiting ? (
              <span className="admin-hh-wait" title="Aún sin respuesta">
                <ClockGlyph />
              </span>
            ) : null}
            {readOnly ? null : (
              <button
                type="button"
                className={`admin-hh-pay${isPaid ? " is-on" : ""}`}
                aria-pressed={isPaid}
                aria-label={isPaid ? `${stay.name}: pago recibido, ver o editar` : `${stay.name}: marcar pago recibido`}
                title={isPaid ? "Pago recibido: ver o editar" : "Marcar pago recibido"}
                draggable={false}
                onClick={(event) => {
                  event.stopPropagation();
                  setPaying(stay.id);
                }}
                onKeyDown={(event) => event.stopPropagation()}
              >
                <CoinGlyph />
              </button>
            )}
            {stay.declined ? <span className="admin-hh-no">No viene</span> : null}
            {stay.declined ? null : (
              <span className="admin-hh-count" title={`${stay.people} ${stay.people === 1 ? "persona" : "personas"}`}>
                <PersonGlyph />
                <b>{stay.people}</b>
                {stay.babies ? <small>+{stay.babies}</small> : null}
              </span>
            )}
          </div>
          <ul className="admin-hh-people">
            {stay.names.map((guest, index) => (
              <li key={`${guest.name}-${index}`}>
                <span>{guest.name}</span>
                {guest.age ? <i>{guest.age}</i> : null}
              </li>
            ))}
          </ul>
          {payment && !readOnly ? (
            <p className="admin-hh-paid">
              {payment.amount != null ? `${payment.currency} ${formatAmount(payment.amount)}` : "Pagó, sin monto"}
              {payment.accountId ? ` · ${accountName(payment.accountId)}` : ""}
            </p>
          ) : null}
        </div>
      </div>
    );
  }

  function room(item: Room) {
    const inside = byRoom(item.id);
    const used = inside.reduce((sum, stay) => sum + stay.people, 0);
    const over = used > item.capacity;
    const free = Math.max(0, item.capacity - used);
    return (
      <div
        key={item.id}
        className={`admin-room is-${item.group}${over ? " is-over" : used === item.capacity ? " is-full" : ""}${overRoom === item.id ? " is-target" : ""}${refused === item.id ? " is-refused" : ""}${picked ? " can-drop" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          if (overRoom !== item.id) setOverRoom(item.id);
        }}
        onDragLeave={() => setOverRoom((current) => (current === item.id ? null : current))}
        onDrop={(event) => dropOn(event, item.id)}
        onClick={() => picked && place(picked, item.id)}
      >
        <header>
          <span className="admin-room-name">{item.name}</span>
          <b className="admin-room-used" aria-label={`${used} de ${item.capacity} personas`}>
            {used}
            <span>/{item.capacity}</span>
          </b>
        </header>
        <div className="admin-room-guests">
          {inside.map(card)}
          {Array.from({ length: free }, (_, slot) => (
            <div key={`free-${slot}`} className="admin-room-slot" aria-hidden="true" />
          ))}
        </div>
        {over ? <p className="admin-room-warn">Sobrecupo: {used - item.capacity} {used - item.capacity === 1 ? "persona" : "personas"} de más</p> : null}
      </div>
    );
  }

  return (
    <section className={`admin-main admin-rooms${readOnly ? " is-readonly" : ""}`} aria-busy={!loaded}>
      <header className="admin-top">
        <div>
          <h1>Bohemia</h1>
          <p>
            {totalPeople} personas en {stays.length} invitaciones · {unplacedPeople} sin habitación · {totalCapacity} lugares
            {overRooms.length ? ` · ${overRooms.length} con sobrecupo` : ""}
            {readOnly ? "" : ` · ${stays.filter((stay) => payments[stay.id]).length} de ${stays.length} pagaron`}
            {readOnly ? " · solo lectura" : ""}
          </p>
          {problem ? <p className="admin-error">{problem}</p> : null}
        </div>
        {readOnly ? null : (
          <section className="admin-money" aria-label="Dinero recibido">
            <div
              className="admin-money-bar"
              role="group"
              aria-label={money.list.length ? "Dinero recibido por cuenta" : "Aún no hay pagos con monto"}
            >
              {money.list.map((part) => {
                const original = [...part.native.entries()].filter(([currency]) => currency !== "USD");
                const tip = `${part.name} · USD ${formatAmount(Math.round(part.usd))}${
                  original.length ? ` (${original.map(([currency, amount]) => `${currency} ${formatAmount(amount)}`).join(" + ")})` : ""
                }`;
                return <span key={part.key} tabIndex={0} aria-label={tip} data-tip={tip} style={{ width: `${(part.usd / money.total) * 100}%`, background: part.color }} />;
              })}
            </div>
            <b
              className="admin-money-total"
              title={money.withoutAmount ? `${money.withoutAmount} ${money.withoutAmount === 1 ? "pago" : "pagos"} sin monto` : undefined}
            >
              USD {formatAmount(Math.round(money.total * 100) / 100)}
            </b>
          </section>
        )}
      </header>
      <div className="admin-rooms-body">
        <aside
          className={`admin-rooms-pool${overRoom === "pool" ? " is-target" : ""}${picked ? " can-drop" : ""}`}
          aria-label="Invitaciones sin habitación"
          onDragOver={(event) => {
            event.preventDefault();
            if (overRoom !== "pool") setOverRoom("pool");
          }}
          onDragLeave={() => setOverRoom((current) => (current === "pool" ? null : current))}
          onDrop={(event) => dropOn(event, null)}
          onClick={() => picked && roomOf[picked] && place(picked, null)}
        >
          <h2>
            Sin habitación <b>{unplacedPeople}</b>
            <span>{unplaced.length === 1 ? "1 invitación" : `${unplaced.length} invitaciones`}</span>
          </h2>
          <div className="admin-rooms-pool-list">
            {unplaced.length === 0 ? (
              <p className="admin-muted">{stays.length === 0 ? "Nadie se queda en Bohemia todavía." : "Todos tienen habitación."}</p>
            ) : (
              unplaced.map(card)
            )}
          </div>
          <p className="admin-rooms-hint">
            {readOnly ? "Vista de solo lectura." : "Arrastra una invitación a una habitación. También puedes tocarla y luego tocar la habitación."}
          </p>
        </aside>
        <div className="admin-rooms-map">
          <h2>
            Beach Huts <span>12 × 2 personas</span>
          </h2>
          <div className="admin-rooms-huts">{ROOMS.filter((item) => item.group === "hut").map(room)}</div>
          <h2>
            Dorms <span>4 × 8 personas</span>
          </h2>
          <div className="admin-rooms-dorms">{ROOMS.filter((item) => item.group === "dorm").map(room)}</div>
        </div>
      </div>
      {paying && !readOnly ? (
        <BohemiaPaymentDialog
          key={paying}
          title={allStays.find((stay) => stay.id === paying)?.name ?? ""}
          existing={payments[paying]}
          accounts={accounts}
          onSave={(payment) => savePayment(paying, payment)}
          onRemove={() => removePayment(paying)}
          onAddAccount={addAccount}
          onRenameAccount={renameAccount}
          onClose={() => setPaying(null)}
        />
      ) : null}
    </section>
  );
}
