import { useEffect, useMemo, useState, type DragEvent } from "react";
import { ageLabel, deskGuests, type DeskHousehold } from "./model";

// Rooms at Bohemia Beach. Capacity is counted in people, never in invitations.
type Room = { id: string; name: string; capacity: number; group: "hut" | "dorm" };

const ROOMS: Room[] = [
  ...Array.from({ length: 12 }, (_, index) => ({
    id: `hut-${index + 1}`,
    name: `Beach Hut ${index + 1}`,
    capacity: 2,
    group: "hut" as const,
  })),
  { id: "dorm-r", name: "Deluxe Dorm R", capacity: 8, group: "dorm" },
  { id: "dorm-l", name: "Deluxe Dorm L", capacity: 8, group: "dorm" },
  { id: "jungle-deck", name: "Jungle Deck", capacity: 8, group: "dorm" },
  { id: "miradorm", name: "Miradorm", capacity: 8, group: "dorm" },
];

const SIDE_COLORS: Record<string, string> = { fer: "#457143", maru: "#e86a5b" };
const STORAGE_KEY = "fm-bohemia-rooms-v1";

type Assignments = Record<string, string>;

function loadAssignments(): Assignments {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Assignments) : {};
  } catch {
    return {};
  }
}

type Stay = {
  id: string;
  name: string;
  people: number;
  babies: number;
  /** Everyone in the invitation, so a card shows who is in it. */
  names: { name: string; age: string | null }[];
  side: string | null;
  waiting: boolean;
};

function PersonGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="8" cy="5" r="2.6" />
      <path d="M3 14c.4-2.8 2.4-4.2 5-4.2s4.6 1.4 5 4.2" />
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
}: {
  desk: DeskHousehold[];
  /** The hotel an invitation is staying at ("bohemia", "gaelia", ...). */
  lodgingOf: (row: DeskHousehold) => string;
  nameOf: (row: DeskHousehold) => string;
}) {
  const [assignments, setAssignments] = useState<Assignments>(loadAssignments);
  const [picked, setPicked] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [overRoom, setOverRoom] = useState<string | null>(null);

  // Everyone staying at Bohemia who has not said they are not coming.
  const stays = useMemo<Stay[]>(
    () =>
      desk
        .filter((row) => lodgingOf(row) === "bohemia" && row.reply !== "declined")
        .map((row) => {
          const guests = deskGuests(row);
          const babies = guests.filter((guest) => guest.ageGroup === "baby").length;
          return {
            id: row.household.id,
            name: nameOf(row),
            people: guests.length - babies,
            babies,
            names: guests.map((guest) => ({
              name: guest.fullName,
              age: guest.ageGroup && guest.ageGroup !== "adult" ? ageLabel(guest.ageGroup) : null,
            })),
            side: row.household.side,
            waiting: row.reply === "waiting",
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "es")),
    [desk, lodgingOf, nameOf],
  );

  // An assignment only counts while its invitation still stays at Bohemia and its room exists.
  const roomOf = useMemo(() => {
    const ids = new Set(stays.map((stay) => stay.id));
    const rooms = new Set(ROOMS.map((room) => room.id));
    const valid: Assignments = {};
    for (const [household, room] of Object.entries(assignments)) {
      if (ids.has(household) && rooms.has(room)) valid[household] = room;
    }
    return valid;
  }, [assignments, stays]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(roomOf));
    } catch {
      /* the plan just won't be remembered */
    }
  }, [roomOf]);

  function place(household: string, room: string | null) {
    setAssignments((current) => {
      const next = { ...current };
      if (room) next[household] = room;
      else delete next[household];
      return next;
    });
    setPicked(null);
    setDragging(null);
    setOverRoom(null);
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

  function card(stay: Stay) {
    const color = stay.side ? SIDE_COLORS[stay.side] : "#d4d4d8";
    return (
      <div
        key={stay.id}
        className={`admin-hh-card${picked === stay.id ? " is-picked" : ""}${dragging === stay.id ? " is-dragging" : ""}`}
        draggable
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
          setPicked((current) => (current === stay.id ? null : stay.id));
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setPicked((current) => (current === stay.id ? null : stay.id));
          }
        }}
      >
        <i className="admin-hh-side" style={{ background: color }} aria-hidden="true" />
        <div className="admin-hh-main">
          <div className="admin-hh-head">
            <span className="admin-hh-name">{stay.name}</span>
            {stay.waiting ? (
              <span className="admin-hh-wait" title="Aún sin respuesta">
                <ClockGlyph />
              </span>
            ) : null}
            <span className="admin-hh-count" title={`${stay.people} ${stay.people === 1 ? "persona" : "personas"}`}>
              <PersonGlyph />
              <b>{stay.people}</b>
              {stay.babies ? <small>+{stay.babies}</small> : null}
            </span>
          </div>
          <ul className="admin-hh-people">
            {stay.names.map((guest, index) => (
              <li key={`${guest.name}-${index}`}>
                <span>{guest.name}</span>
                {guest.age ? <i>{guest.age}</i> : null}
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  }

  function room(item: Room) {
    const inside = byRoom(item.id);
    const used = inside.reduce((sum, stay) => sum + stay.people, 0);
    const over = used > item.capacity;
    const seats = Math.max(item.capacity, used);
    return (
      <div
        key={item.id}
        className={`admin-room is-${item.group}${over ? " is-over" : used === item.capacity ? " is-full" : ""}${overRoom === item.id ? " is-target" : ""}${picked ? " can-drop" : ""}`}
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
        <div className="admin-room-seats" aria-hidden="true">
          {Array.from({ length: seats }, (_, seat) => (
            <i key={seat} className={`${seat < used ? "is-taken" : ""}${seat >= item.capacity ? " is-extra" : ""}`} />
          ))}
        </div>
        <div className="admin-room-guests">
          {inside.length === 0 ? <span className="admin-room-empty">Libre</span> : inside.map(card)}
        </div>
        {over ? <p className="admin-room-warn">Sobrecupo: {used - item.capacity} {used - item.capacity === 1 ? "persona" : "personas"} de más</p> : null}
      </div>
    );
  }

  return (
    <section className="admin-main admin-rooms">
      <header className="admin-top">
        <div>
          <h1>Bohemia</h1>
          <p>
            {totalPeople} personas en {stays.length} invitaciones · {unplacedPeople} sin habitación · {totalCapacity} lugares
            {overRooms.length ? ` · ${overRooms.length} con sobrecupo` : ""}
          </p>
        </div>
        <div className="admin-top-actions">
          <button
            className="admin-btn admin-btn-ghost"
            type="button"
            disabled={Object.keys(roomOf).length === 0}
            onClick={() => {
              if (window.confirm("Se quitan todas las asignaciones de habitaciones.")) setAssignments({});
            }}
          >
            Vaciar habitaciones
          </button>
        </div>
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
            Arrastra una invitación a una habitación. También puedes tocarla y luego tocar la habitación.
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
    </section>
  );
}
