import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { hotels } from "../../data/hotels";
import type { ActivitySignup, AdminHousehold, AdminRsvp, AdminTourReservation } from "../../lib/sheets";
import { adminLogReminder, adminSaveSettings, adminSetInviteSent, adminSetLodging, adminUpdateHousehold } from "../../lib/sheets";
import type { Contribution, PaymentSettings } from "../../types";
import { AdminGifts } from "./AdminGifts";
import { AdminPanel, CreateHousehold } from "./AdminPanel";
import { AdminReplies } from "./AdminReplies";
import { AdminTours } from "./AdminTours";
import { downloadGuestSheet } from "./excel";
import {
  ACTIVITY_COLUMNS,
  activityCell,
  ageLabel,
  buildDesk,
  busLabel,
  childrenLabel,
  deskGuests,
  EXPORT_HEADERS,
  ageHeadcount,
  formatAgeHeads,
  formatHeads,
  giftLabel,
  guestExportRow,
  headsOf,
  matchesFacets,
  matchesQuery,
  memberHeadcount,
  guestNote,
  personDiet,
  personFood,
  sortName,
  planLabel,
  replyLabel,
  reminderWhen,
  rsvpPersonFor,
  TOUR_COLUMNS,
  tourCell,
  facetCount,
  NO_FACETS,
  type FacetId,
  type Facets,
} from "./model";

const hotelOptions = [...hotels].sort((a, b) => a.name.localeCompare(b.name, "es"));

const lodgingAliases: Record<string, string> = {
  blue_mango_hut: "blue-mango",
  blue_mango_suite: "blue-mango",
};

const longestHotelLabel = hotelOptions.reduce(
  (longest, hotel) => (hotel.name.length > longest.length ? hotel.name : longest),
  "Sin hotel",
);

function lodgingChoice(value: string) {
  if (hotelOptions.some((hotel) => hotel.id === value)) return value;
  return lodgingAliases[value] ?? "";
}

export function AdminDesk({
  households,
  rsvps,
  contributions,
  reservations,
  signups,
  settings,
  readOnly = false,
  onPreview,
  onSettings,
  onReload,
  onSignOut,
}: {
  households: AdminHousehold[];
  rsvps: AdminRsvp[];
  contributions: Contribution[];
  reservations: AdminTourReservation[];
  signups: ActivitySignup[];
  settings: PaymentSettings;
  /** The planner: no emails, no gifts, no editing. She can still log reminders. */
  readOnly?: boolean;
  /** The planner's way into the guest site: starts the sample-invitation preview. */
  onPreview?: () => void;
  onSettings: (settings: PaymentSettings) => void;
  onReload: () => Promise<void>;
  onSignOut: () => void;
}) {
  const [query, setQuery] = useState("");
  const [facets, setFacets] = useState<Facets>(NO_FACETS);
  const [nameOrder, setNameOrder] = useState<"az" | "za">("az");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [sentOverride, setSentOverride] = useState<Record<string, boolean>>({});
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [lodgingOverride, setLodgingOverride] = useState<Record<string, string>>({});
  const [lodgingId, setLodgingId] = useState<string | null>(null);
  const [nameOverride, setNameOverride] = useState<Record<string, string>>({});
  const [namingId, setNamingId] = useState<string | null>(null);
  const [tab, setTab] = useState<"guests" | "gifts" | "tours" | "transfers" | "replies">("guests");

  const desk = useMemo(
    () => buildDesk(households, rsvps, contributions, reservations, signups),
    [households, rsvps, contributions, reservations, signups],
  );
  const visible = desk
    .filter(
      (row) =>
        matchesFacets(row, facets, { inviteSent: inviteSent(row.household), lodging: lodgingValue(row.household) }) &&
        matchesQuery(row, query),
    )
    .sort((a, b) => {
      const result = sortName(a).localeCompare(sortName(b), "es");
      return nameOrder === "az" ? result : -result;
    });
  const selected = readOnly ? null : (desk.find((row) => row.household.id === selectedId) ?? null);
  const peopleCount = visible.reduce((sum, row) => sum + deskGuests(row).length, 0);

  useEffect(() => {
    setSentOverride({});
    setLodgingOverride({});
    setNameOverride({});
  }, [households]);

  function inviteSent(household: AdminHousehold) {
    if (household.id in sentOverride) return sentOverride[household.id];
    return Boolean(household.inviteSentAt);
  }

  async function toggleInvite(household: AdminHousehold) {
    const next = !inviteSent(household);
    setSendingId(household.id);
    setSentOverride((current) => ({ ...current, [household.id]: next }));
    try {
      await adminSetInviteSent(household.id, next);
      await onReload();
    } catch {
      setSentOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
    } finally {
      setSendingId(null);
    }
  }

  function lodgingValue(household: AdminHousehold) {
    if (household.id in lodgingOverride) return lodgingOverride[household.id];
    return lodgingChoice(household.lodging);
  }

  async function chooseLodging(household: AdminHousehold, lodging: string) {
    setLodgingId(household.id);
    setLodgingOverride((current) => ({ ...current, [household.id]: lodging }));
    try {
      await adminSetLodging(household.id, lodging);
      await onReload();
    } catch {
      setLodgingOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
    } finally {
      setLodgingId(null);
    }
  }

  function householdName(household: AdminHousehold) {
    if (household.id in nameOverride) return nameOverride[household.id];
    return household.displayName;
  }

  async function renameHousehold(household: AdminHousehold, displayName: string) {
    setNamingId(household.id);
    setNameOverride((current) => ({ ...current, [household.id]: displayName }));
    try {
      await adminUpdateHousehold({ ...household, displayName });
      await onReload();
    } catch (cause) {
      setNameOverride((current) => {
        const copy = { ...current };
        delete copy[household.id];
        return copy;
      });
      throw cause;
    } finally {
      setNamingId(null);
    }
  }

  function hotelName(lodging: string) {
    return hotelOptions.find((hotel) => hotel.id === lodging)?.name ?? "Sin hotel";
  }

  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem("fm-admin-nav") === "1";
    } catch {
      return false;
    }
  });
  function toggleNav() {
    setNavCollapsed((value) => {
      try {
        localStorage.setItem("fm-admin-nav", value ? "0" : "1");
      } catch {
        /* the choice just won't be remembered */
      }
      return !value;
    });
  }

  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminderError, setReminderError] = useState("");

  // `day` is a yyyy-mm-dd date from the picker; empty means now. Past days are saved at noon
  // local time so the date never shifts with the time zone.
  async function logReminder(id: string, day: string) {
    setReminderError("");
    setRemindingId(id);
    try {
      const at = day && day !== dayKey(new Date()) ? new Date(`${day}T12:00:00`).toISOString() : undefined;
      await adminLogReminder([id], at);
      await onReload();
    } catch {
      setReminderError("No se pudo guardar el recordatorio. Inténtalo de nuevo.");
    } finally {
      setRemindingId(null);
    }
  }

  function toggleFacet(id: FacetId, value: string) {
    setFacets((current) => ({
      ...current,
      [id]: current[id].includes(value) ? current[id].filter((item) => item !== value) : [...current[id], value],
    }));
  }

  function downloadExcel() {
    const rows = desk.flatMap((row) =>
      deskGuests(row).map((guest) =>
        guestExportRow({
          invitation: householdName(row.household),
          sent: inviteSent(row.household),
          hotel: hotelName(lodgingValue(row.household)),
          row,
          guest,
        }),
      ),
    );
    // The planner's file has no email or gift columns, same as her screen.
    const drop = new Set(readOnly ? [EXPORT_HEADERS.indexOf("Email"), EXPORT_HEADERS.indexOf("Regalos")] : []);
    const keep = (_cell: string, index: number) => !drop.has(index);
    downloadGuestSheet(EXPORT_HEADERS.filter(keep), rows.map((row) => row.filter(keep)));
  }

  return (
    <main
      className={`admin-desk${tab === "guests" && (selected || creating) ? " has-panel" : ""}${navCollapsed ? " nav-collapsed" : ""}`}
    >
      <aside className="admin-nav">
        <div className="admin-nav-head">
          <div className="admin-brand">
            <strong>Matri FM</strong>
            <span>Admin</span>
          </div>
          <button
            type="button"
            className="admin-nav-toggle"
            onClick={toggleNav}
            aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? "Mostrar el menú" : "Ocultar el menú"}
            title={navCollapsed ? "Mostrar el menú" : "Ocultar el menú"}
          >
            <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
              <path d="M3 4.5h14M3 10h14M3 15.5h14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <button
          type="button"
          className={`admin-nav-item${tab === "guests" ? " is-current" : ""}`}
          aria-current={tab === "guests" ? "page" : undefined}
          title="Invitados"
          onClick={() => setTab("guests")}
        >
          <span className="admin-nav-mark" aria-hidden="true">I</span>
          <span className="admin-nav-text">Invitados</span>
        </button>
        <button
          type="button"
          className={`admin-nav-item${tab === "replies" ? " is-current" : ""}`}
          aria-current={tab === "replies" ? "page" : undefined}
          title="Respuestas"
          onClick={() => setTab("replies")}
        >
          <span className="admin-nav-mark" aria-hidden="true">R</span>
          <span className="admin-nav-text">Respuestas</span>
        </button>
        {readOnly ? null : (
          <button
            type="button"
            className={`admin-nav-item${tab === "gifts" ? " is-current" : ""}`}
            aria-current={tab === "gifts" ? "page" : undefined}
          title="Regalos"
            onClick={() => setTab("gifts")}
          >
            <span className="admin-nav-mark" aria-hidden="true">G</span>
            <span className="admin-nav-text">Regalos</span>
          </button>
        )}
        <button
          type="button"
          className={`admin-nav-item${tab === "tours" ? " is-current" : ""}`}
          aria-current={tab === "tours" ? "page" : undefined}
          title="Tours"
          onClick={() => setTab("tours")}
        >
          <span className="admin-nav-mark" aria-hidden="true">T</span>
          <span className="admin-nav-text">Tours</span>
        </button>
        {readOnly ? null : (
          <button
            type="button"
            className={`admin-nav-item${tab === "transfers" ? " is-current" : ""}`}
            aria-current={tab === "transfers" ? "page" : undefined}
          title="Transferencias"
            onClick={() => setTab("transfers")}
          >
            <span className="admin-nav-mark" aria-hidden="true">$</span>
            <span className="admin-nav-text">Transferencias</span>
          </button>
        )}
        <div className="admin-nav-foot">
          <Link
            className="admin-btn admin-btn-ghost"
            to="/invite"
            onClick={onPreview}
            title={onPreview ? "Vista previa de la invitación" : "Ver invitación"}
          >
            <span className="admin-nav-mark" aria-hidden="true">↗</span>
            <span className="admin-nav-text">{onPreview ? "Vista previa de la invitación" : "Ver invitación"}</span>
          </Link>
          <button className="admin-btn admin-btn-ghost" type="button" onClick={onSignOut} title="Salir">
            <span className="admin-nav-mark" aria-hidden="true">⎋</span>
            <span className="admin-nav-text">Salir</span>
          </button>
        </div>
      </aside>
      {tab === "transfers" && !readOnly ? (
        <section className="admin-main">
          <header className="admin-top">
            <div>
              <h1>Transferencias</h1>
              <p>Datos que ven los invitados al pagar.</p>
            </div>
          </header>
          <div className="admin-sheet">
            <div className="admin-settings">
              <SettingsForm settings={settings} onSettings={onSettings} />
            </div>
          </div>
        </section>
      ) : tab === "replies" ? (
        <AdminReplies desk={desk} onReload={onReload} readOnly={readOnly} />
      ) : tab === "gifts" && !readOnly ? (
        <AdminGifts
          contributions={contributions}
          households={households}
          settings={settings}
          onOpenHousehold={(id) => {
            setCreating(false);
            setSelectedId(id);
            setTab("guests");
          }}
          onReload={onReload}
        />
      ) : tab === "tours" ? (
        <AdminTours
          readOnly={readOnly}
          reservations={reservations}
          households={households}
          onOpenHousehold={(id) => {
            setCreating(false);
            setSelectedId(id);
            setTab("guests");
          }}
          onReload={onReload}
        />
      ) : (
      <section className="admin-main">
        <header className="admin-top">
          <div>
            <h1>Invitados</h1>
            <p>
              {visible.length} invitaciones · {peopleCount} personas
            </p>
          </div>
          <div className="admin-top-actions">
            <button className="admin-btn admin-btn-ghost" type="button" onClick={downloadExcel}>
              Descargar Excel
            </button>
            <label className="admin-search">
              <span className="sr-only">Buscar</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={readOnly ? "Buscar nombre, teléfono o código" : "Buscar nombre, email o código"}
              />
            </label>
            {readOnly ? null : (
              <button
                className="admin-btn"
                type="button"
                onClick={() => {
                  setSelectedId(null);
                  setCreating(true);
                }}
              >
                Nueva invitación
              </button>
            )}
          </div>
        </header>
        {reminderError ? <p className="admin-error">{reminderError}</p> : null}

        <DeskWidgets desk={desk} facets={facets} onToggle={toggleFacet} onClear={() => setFacets(NO_FACETS)} />
        <div className="admin-desk-body">
          <div className="admin-sheet">
            <table>
              <thead>
                <tr>
                  <th aria-sort={nameOrder === "az" ? "ascending" : "descending"}>
                    <button
                      type="button"
                      className="admin-sort"
                      onClick={() => setNameOrder((value) => (value === "az" ? "za" : "az"))}
                    >
                      Persona
                      <span aria-hidden="true">{nameOrder === "az" ? "A–Z" : "Z–A"}</span>
                    </button>
                  </th>
                  {readOnly ? null : <th>Email</th>}
                  <th>Teléfono</th>
                  <th>Invitación</th>
                  <th>Último recordatorio</th>
                  <th className="admin-hotel-col">Hotel</th>
                  <th className="is-reply">Respuesta</th>
                  <th className="is-reply">Plan</th>
                  <th className="is-reply">Bus</th>
                  <th className="is-reply">Comida</th>
                  <th className="is-reply">Dieta</th>
                  <th className="is-reply">Nota</th>
                  <th className="is-reply">Niños</th>
                  {readOnly ? null : <th className="is-pay">Regalos</th>}
                  {TOUR_COLUMNS.map((tour) => (
                    <th key={tour.id} className="is-pay">
                      {tour.label}
                    </th>
                  ))}
                  {ACTIVITY_COLUMNS.map((activity) => (
                    <th key={activity.id} className="is-activity">
                      {activity.label}
                    </th>
                  ))}
                </tr>
              </thead>
              {visible.map((row) => (
                <HouseholdRows
                  key={row.household.id}
                  row={row}
                  readOnly={readOnly}
                  reminderBusy={remindingId === row.household.id}
                  onLogReminder={(day) => void logReminder(row.household.id, day)}
                  selected={selectedId === row.household.id}
                  inviteSent={inviteSent(row.household)}
                  inviteBusy={sendingId === row.household.id}
                  onToggleInvite={() => void toggleInvite(row.household)}
                  lodging={lodgingValue(row.household)}
                  lodgingBusy={lodgingId === row.household.id}
                  onLodging={(lodging) => void chooseLodging(row.household, lodging)}
                  name={householdName(row.household)}
                  nameBusy={namingId === row.household.id}
                  onRename={(displayName) => renameHousehold(row.household, displayName)}
                  onSelect={() => {
                    if (readOnly) return;
                    setCreating(false);
                    setSelectedId(row.household.id);
                  }}
                />
              ))}
            </table>
            {visible.length === 0 ? <p className="admin-muted">Nada coincide con esta búsqueda.</p> : null}
          </div>
          {creating ? (
            <CreateHousehold
              onClose={() => setCreating(false)}
              onCreated={async (id) => {
                await onReload();
                setCreating(false);
                setSelectedId(id);
              }}
            />
          ) : selected ? (
            <AdminPanel
              row={selected}
              households={desk.map((item) => item.household)}
              onClose={() => setSelectedId(null)}
              onSaved={onReload}
              onOpen={(id) => setSelectedId(id)}
            />
          ) : null}
        </div>
      </section>
      )}
    </main>
  );
}

function DeskWidgets({
  desk,
  facets,
  onToggle,
  onClear,
}: {
  desk: ReturnType<typeof buildDesk>;
  facets: Facets;
  onToggle: (id: FacetId, value: string) => void;
  onClear: () => void;
}) {
  const everyone = memberHeadcount(desk);
  const totalHeads = headsOf(everyone) || 1;
  const comingAges = ageHeadcount(desk, "coming");
  const replies = (
    [
      ["coming", "Vienen"],
      ["waiting", "Sin respuesta"],
      ["declined", "No vienen"],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    count: memberHeadcount(desk, (row) => row.reply === id),
  }));
  const sides = (
    [
      ["maru", "Maru"],
      ["fer", "Fer"],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    count: memberHeadcount(desk, (row) => row.household.side === id),
  }));
  const kinds = (
    [
      ["familia", "Familia"],
      ["amigos", "Amigos"],
    ] as const
  ).map(([id, label]) => ({
    id,
    label,
    count: memberHeadcount(desk, (row) => row.household.kind === id),
  }));
  const noSide = memberHeadcount(desk, (row) => !row.household.side);
  const noKind = memberHeadcount(desk, (row) => !row.household.kind);

  return (
    <section className="admin-widgets" aria-label="Resumen y filtros">
      <article className="admin-widget">
        <header>
          <span>Respuesta</span>
          <b>{formatHeads(everyone)}</b>
        </header>
        <div className="admin-stack" role="group" aria-label="Respuesta">
          {replies.map((part) => (
            <button
              key={part.id}
              type="button"
              className={`is-${part.id}${facets.reply.includes(part.id) ? " is-on" : ""}`}
              style={{ width: `${(headsOf(part.count) / totalHeads) * 100}%` }}
              aria-pressed={facets.reply.includes(part.id)}
              aria-label={part.id === "coming" ? `${part.label}: ${formatAgeHeads(comingAges)}` : `${part.label}: ${formatHeads(part.count)}`}
              disabled={headsOf(part.count) === 0}
              onClick={() => onToggle("reply", part.id)}
            />
          ))}
        </div>
        <div className="admin-legend">
          {replies.map((part) => (
            <button
              key={part.id}
              type="button"
              className={`${facets.reply.includes(part.id) ? "is-on" : ""}${part.id === "coming" ? " is-ages" : ""}`}
              aria-pressed={facets.reply.includes(part.id)}
              aria-label={part.id === "coming" ? `${part.label}: ${formatAgeHeads(comingAges)}` : undefined}
              onClick={() => onToggle("reply", part.id)}
            >
              <i className={`is-${part.id}`} />
              {part.label}
              <b>{formatHeads(part.count)}</b>
              {part.id === "coming" ? (
                <span className="admin-age-split">
                  <span className="admin-age-eq">=</span>
                  <span><b>{comingAges.adults}</b> {comingAges.adults === 1 ? "adulto" : "adultos"}</span>
                  {comingAges.teens > 0 ? (
                    <span><b>{comingAges.teens}</b> {comingAges.teens === 1 ? "adolescente" : "adolescentes"}</span>
                  ) : null}
                  <span><b>{comingAges.kids}</b> {comingAges.kids === 1 ? "niño" : "niños"}</span>
                  <span><b>{comingAges.babies}</b> {comingAges.babies === 1 ? "bebé" : "bebés"}</span>
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </article>

      <DonutsWidget
        facets={facets}
        onToggle={onToggle}
        groups={[
          { title: "Lista", facet: "side", rows: sides, rest: { id: "none", label: "Sin lista", count: noSide } },
          { title: "Tipo", facet: "kind", rows: kinds, rest: { id: "none", label: "Sin tipo", count: noKind } },
        ]}
      />

      <FiltersCard facets={facets} onToggle={onToggle} onClear={onClear} />
    </section>
  );
}

const DONUT_COLORS: Record<string, string> = {
  maru: "#e86a5b",
  fer: "#457143",
  familia: "#71717a",
  amigos: "#ca8a04",
  none: "#d4d4d8",
};

type DonutRow = { id: string; label: string; count: ReturnType<typeof memberHeadcount> };

type DonutGroup = {
  title: string;
  facet: "side" | "kind";
  rows: DonutRow[];
  /** People not assigned to any of the rows, so the donut adds up to the overall total. */
  rest: DonutRow;
};

// One donut. There is no legend: pointing at (or tabbing to) a slice shows its name and count in the
// middle, and clicking a slice filters the list by it, like the bar in the Respuesta card.
function Donut({
  group,
  selected,
  onToggle,
}: {
  group: DonutGroup;
  selected: string[];
  onToggle: (id: string) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const parts = [...group.rows, group.rest].map((row) => ({ ...row, heads: headsOf(row.count) })).filter((part) => part.heads > 0);
  const total = parts.reduce((sum, part) => sum + part.heads, 0);
  const people = parts.reduce((sum, part) => sum + part.count.people, 0);
  const babies = parts.reduce((sum, part) => sum + part.count.babies, 0);
  const focus = parts.find((part) => part.id === hover) ?? null;
  const filtered = parts.some((part) => selected.includes(part.id));
  let from = 0;
  return (
    <section className="admin-donut-group" aria-label={group.title}>
      <h3>{group.title}</h3>
      <div className={`admin-donut${hover ? " has-hover" : ""}`}>
        <svg viewBox="0 0 100 100" role="group" aria-label={`${group.title}: ${parts.map((part) => `${part.label} ${formatHeads(part.count)}`).join(", ")}`}>
          <circle className="admin-donut-track" cx="50" cy="50" r="40" pathLength="100" />
          {parts.map((part) => {
            const share = (part.heads / total) * 100;
            const gap = parts.length > 1 ? Math.min(0.8, share / 3) : 0;
            const start = from;
            from += share;
            const on = selected.includes(part.id);
            const dim = (filtered && !on) || (hover !== null && hover !== part.id);
            return (
              <circle
                key={part.id}
                className={`admin-donut-slice${on ? " is-on" : ""}${dim ? " is-dim" : ""}`}
                cx="50"
                cy="50"
                r="40"
                pathLength="100"
                stroke={DONUT_COLORS[part.id] ?? "#a1a1aa"}
                strokeDasharray={`${Math.max(share - gap, 0.1)} ${100 - Math.max(share - gap, 0.1)}`}
                strokeDashoffset={-(start + gap / 2)}
                transform="rotate(-90 50 50)"
                role="button"
                tabIndex={0}
                aria-pressed={on}
                aria-label={`${part.label}: ${formatHeads(part.count)}. Filtrar la lista`}
                onMouseEnter={() => setHover(part.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(part.id)}
                onBlur={() => setHover(null)}
                onClick={() => onToggle(part.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onToggle(part.id);
                  }
                }}
              >
                <title>{`${part.label}: ${formatHeads(part.count)}`}</title>
              </circle>
            );
          })}
        </svg>
        <span className="admin-donut-total" aria-hidden="true">
          {focus ? <small className="admin-donut-name">{focus.label}</small> : null}
          <b>{focus ? focus.count.people : people}</b>
          {(focus ? focus.count.babies : babies) ? <small>+{focus ? focus.count.babies : babies}</small> : null}
        </span>
      </div>
    </section>
  );
}

function DonutsWidget({
  groups,
  facets,
  onToggle,
}: {
  groups: DonutGroup[];
  facets: Facets;
  onToggle: (id: FacetId, value: string) => void;
}) {
  return (
    <article className="admin-widget admin-donuts">
      {groups.map((group) => (
        <Donut key={group.title} group={group} selected={facets[group.facet]} onToggle={(id) => onToggle(group.facet, id)} />
      ))}
    </article>
  );
}

type FilterOption = { value: string; label: string; dot?: string };
type FilterGroup = { id: FacetId; label: string; options: FilterOption[] };

const FILTER_GROUPS: FilterGroup[] = [
  { id: "invite", label: "Invitación", options: [{ value: "sent", label: "Enviada" }, { value: "unsent", label: "Sin enviar" }] },
  {
    id: "reply",
    label: "Respuesta",
    options: [
      { value: "coming", label: "Vienen" },
      { value: "waiting", label: "Sin respuesta" },
      { value: "declined", label: "No vienen" },
    ],
  },
  {
    id: "side",
    label: "Lista",
    options: [
      { value: "maru", label: "Maru", dot: DONUT_COLORS.maru },
      { value: "fer", label: "Fer", dot: DONUT_COLORS.fer },
      { value: "none", label: "Sin lista", dot: DONUT_COLORS.none },
    ],
  },
  {
    id: "kind",
    label: "Tipo",
    options: [
      { value: "familia", label: "Familia", dot: DONUT_COLORS.familia },
      { value: "amigos", label: "Amigos", dot: DONUT_COLORS.amigos },
      { value: "none", label: "Sin tipo", dot: DONUT_COLORS.none },
    ],
  },
  { id: "kids", label: "Niños", options: [{ value: "yes", label: "Con niños" }, { value: "no", label: "Sin niños" }] },
  {
    id: "hotel",
    label: "Hotel",
    options: [...hotelOptions.map((hotel) => ({ value: hotel.id, label: hotel.name })), { value: "none", label: "Sin hotel" }],
  },
];

// One filter: a button that opens a checklist. Several ticks mean "any of these".
function FilterMenu({
  group,
  selected,
  onToggle,
}: {
  group: FilterGroup;
  selected: string[];
  onToggle: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      const target = event.target as Node;
      if (pop.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const width = 250;
      const height = 14 + group.options.length * 34;
      setPlace({
        top: rect.bottom + 6 + height > window.innerHeight ? Math.max(8, rect.top - height - 6) : rect.bottom + 6,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    setOpen(true);
  }

  const picked = group.options.filter((option) => selected.includes(option.value)).map((option) => option.label);
  const text = picked.length === 0 ? group.label : picked.length === 1 ? `${group.label}: ${picked[0]}` : `${group.label} · ${picked.length}`;
  return (
    <div className="admin-filter-item">
      <button
        ref={trigger}
        type="button"
        className={`admin-chip admin-chip-menu${picked.length ? " is-on" : ""}`}
        aria-label={`Filtro ${group.label}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        <span>{text}</span>
        <svg viewBox="0 0 12 12" width="10" height="10" fill="none" aria-hidden="true">
          <path d="m2.5 4.5 3.5 3.5 3.5-3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open ? (
        <div ref={pop} className="admin-filter-pop" role="listbox" aria-label={group.label} aria-multiselectable="true" style={{ top: place.top, left: place.left }}>
          {group.options.map((option) => {
            const on = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={on}
                className={on ? "is-on" : ""}
                onClick={() => onToggle(option.value)}
              >
                <span className="admin-pop-check" aria-hidden="true" />
                {option.dot ? <i className="admin-opt-dot" style={{ background: option.dot }} aria-hidden="true" /> : null}
                {option.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

// The filters card: four dropdowns in one row, and the chosen answers shown below as tags you can remove.
function FiltersCard({
  facets,
  onToggle,
  onClear,
}: {
  facets: Facets;
  onToggle: (id: FacetId, value: string) => void;
  onClear: () => void;
}) {
  const active = facetCount(facets);
  const tags = FILTER_GROUPS.flatMap((group) =>
    group.options.filter((option) => facets[group.id].includes(option.value)).map((option) => ({ group, option })),
  );
  return (
    <article className="admin-widget admin-filter-card" aria-label="Filtros de la lista">
      <header>
        <span>Filtros</span>
        {active ? (
          <button type="button" className="admin-filter-clear" onClick={onClear}>
            Limpiar ({active})
          </button>
        ) : null}
      </header>
      <div className="admin-filter-rows">
        {FILTER_GROUPS.map((group) => (
          <FilterMenu key={group.id} group={group} selected={facets[group.id]} onToggle={(value) => onToggle(group.id, value)} />
        ))}
      </div>
      <div className="admin-filter-tags">
        {tags.length === 0 ? (
          <span className="admin-filter-hint">Elige uno o varios en cada filtro para acotar la lista.</span>
        ) : (
          tags.map(({ group, option }) => (
            <button
              key={`${group.id}-${option.value}`}
              type="button"
              className="admin-filter-tag"
              aria-label={`Quitar ${group.label}: ${option.label}`}
              onClick={() => onToggle(group.id, option.value)}
            >
              {option.dot ? <i className="admin-opt-dot" style={{ background: option.dot }} aria-hidden="true" /> : null}
              {option.label}
              <svg viewBox="0 0 12 12" width="9" height="9" fill="none" aria-hidden="true">
                <path d="m3 3 6 6M9 3 3 9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
          ))
        )}
      </div>
    </article>
  );
}

function HouseholdRows({
  row,
  readOnly,
  reminderBusy,
  onLogReminder,
  selected,
  inviteSent,
  inviteBusy,
  onToggleInvite,
  lodging,
  lodgingBusy,
  onLodging,
  name,
  nameBusy,
  onRename,
  onSelect,
}: {
  row: ReturnType<typeof buildDesk>[number];
  readOnly: boolean;
  reminderBusy: boolean;
  onLogReminder: (day: string) => void;
  selected: boolean;
  inviteSent: boolean;
  inviteBusy: boolean;
  onToggleInvite: () => void;
  lodging: string;
  lodgingBusy: boolean;
  onLodging: (lodging: string) => void;
  name: string;
  nameBusy: boolean;
  onRename: (displayName: string) => Promise<void>;
  onSelect: () => void;
}) {
  const { household } = row;
  const guests = deskGuests(row);
  const span = guests.length;
  const columns = 14 - (readOnly ? 2 : 0) + TOUR_COLUMNS.length + ACTIVITY_COLUMNS.length;
  const coming = Boolean(row.rsvp?.attending);
  const plan = coming ? planLabel(row.rsvp?.people ?? []) : "—";
  const bus = coming ? busLabel(row.rsvp?.people ?? []) : "—";
  const children = coming ? childrenLabel(row.rsvp?.children ?? []) : "—";
  const gifts = giftLabel(row.contributions);

  return (
    <>
      <tbody className={`admin-household${selected ? " is-selected" : ""}${household.side ? ` is-${household.side}` : ""}`}>
        {guests.map((guest, index) => {
          const person = rsvpPersonFor(row, guest.fullName);
          return (
            <tr key={guest.id}>
              <td>
                {index === 0 ? (
                  <span className="admin-sticker-row">
                    {readOnly ? (
                      <span className="admin-sticker">{name}</span>
                    ) : (
                      <NameSticker name={name} busy={nameBusy} onRename={onRename} />
                    )}
                    <GuestTags side={household.side} kind={household.kind} />
                  </span>
                ) : null}
                <button type="button" onClick={onSelect}>
                  <span className="admin-guest-name">
                    <b>{guest.fullName}</b>
                    {guest.ageGroup && guest.ageGroup !== "adult" ? (
                      <i className={`admin-age is-${guest.ageGroup}`}>{ageLabel(guest.ageGroup)}</i>
                    ) : null}
                  </span>
                </button>
              </td>
              {readOnly ? null : <td>{guest.email ? guest.email : <em>sin email</em>}</td>}
              <td>
                {guest.phone ? (
                  <a href={`https://wa.me/${guest.phone}`} target="_blank" rel="noreferrer">
                    +{guest.phone}
                  </a>
                ) : guest.openSeat ? null : (
                  <em>sin teléfono</em>
                )}
              </td>
              {index === 0 ? (
                <>
                  <td className="admin-span" rowSpan={span}>
                    <button
                      type="button"
                      className={`admin-sent${inviteSent ? " is-on" : ""}`}
                      aria-pressed={inviteSent}
                      disabled={inviteBusy || readOnly}
                      onClick={onToggleInvite}
                    >
                      <span />
                      {inviteSent ? "Enviada" : "Sin enviar"}
                    </button>
                  </td>
                  <td className="admin-span admin-reminder" rowSpan={span}>
                    {row.reply === "declined" ? (
                      // They already said they are not coming: nobody needs to chase them.
                      <span className="admin-reminder-na" role="img" aria-label="No aplica: respondieron que no vienen" title="No aplica: respondieron que no vienen" />
                    ) : (
                      <ReminderCell
                        at={household.lastReminderAt}
                        by={household.lastReminderBy}
                        busy={reminderBusy}
                        onLog={onLogReminder}
                      />
                    )}
                  </td>
                  <td className="admin-span admin-hotel-col" rowSpan={span}>
                    <span className="admin-hotel-fit">
                      <span aria-hidden="true">{longestHotelLabel}</span>
                      <select
                        className="admin-hotel"
                        aria-label={`Hotel de ${household.displayName}`}
                        value={lodging}
                        disabled={lodgingBusy || readOnly}
                        onChange={(event) => onLodging(event.target.value)}
                      >
                        <option value="">Sin hotel</option>
                        {hotelOptions.map((hotel) => (
                          <option key={hotel.id} value={hotel.id}>
                            {hotel.name}
                          </option>
                        ))}
                      </select>
                    </span>
                  </td>
                </>
              ) : null}
              {index === 0 ? (
                <>
                  <td className="admin-span is-reply" rowSpan={span}>
                    {replyLabel(row.reply)}
                  </td>
                  <td className="admin-span is-reply" rowSpan={span}>
                    {plan}
                  </td>
                  <td className="admin-span is-reply" rowSpan={span}>
                    {bus}
                  </td>
                </>
              ) : null}
              <td className="is-reply">{personFood(person)}</td>
              <td className="is-reply" title={personDiet(person)}>
                {personDiet(person)}
              </td>
              <td className="is-reply admin-ellipsis" title={guestNote(row, guest.fullName)}>
                {guestNote(row, guest.fullName)}
              </td>
              {index === 0 ? (
                <>
                  <td className="admin-span is-reply admin-ellipsis" rowSpan={span} title={children}>
                    {children}
                  </td>
                  {readOnly ? null : (
                    <td className="admin-span is-pay admin-ellipsis" rowSpan={span} title={gifts}>
                      {gifts}
                    </td>
                  )}
                  {TOUR_COLUMNS.map((tour) => {
                    const label = tourCell(row.tours, tour.id);
                    return (
                      <td key={tour.id} className="admin-span is-pay" rowSpan={span} title={label}>
                        {label}
                      </td>
                    );
                  })}
                  {ACTIVITY_COLUMNS.map((activity) => (
                    <td key={activity.id} className="admin-span is-activity" rowSpan={span}>
                      {activityCell(row.activities, activity.id)}
                    </td>
                  ))}
                </>
              ) : null}
            </tr>
          );
        })}
      </tbody>
      <tbody className="admin-household-gap" aria-hidden="true">
        <tr>
          <td colSpan={columns} />
        </tr>
      </tbody>
    </>
  );
}

/** yyyy-mm-dd in local time, the format a date input uses. */
function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function CalendarCheckIcon() {
  return (
    <svg viewBox="0 0 20 20" width="16" height="16" fill="none" aria-hidden="true">
      <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
      <path d="M3 8.5h14M7 2.75v3M13 2.75v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="m7.6 12.7 1.7 1.7 3.2-3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// "hace 3 días · Fer" with a calendar button. The button opens a small pop-up with the date set
// to today; Registrar saves it. Nothing here can remove a reminder.
function ReminderCell({
  at,
  by,
  busy,
  onLog,
}: {
  at: string;
  by: string;
  busy: boolean;
  onLog: (day: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState("");
  const [place, setPlace] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const today = dayKey(new Date());

  useEffect(() => {
    if (!open) return;
    function close(event: Event) {
      const target = event.target as Node;
      if (pop.current?.contains(target) || trigger.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  function toggle() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = trigger.current?.getBoundingClientRect();
    if (rect) {
      const width = 232;
      const below = rect.bottom + 8;
      setPlace({
        top: below + 150 > window.innerHeight ? Math.max(8, rect.top - 150 - 8) : below,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    setDay(today);
    setOpen(true);
  }

  return (
    <div className="admin-reminder-line">
      <span className="admin-reminder-text">
        <span className={`admin-reminder-when${at ? "" : " is-empty"}`}>{reminderWhen(at)}</span>
        {at && by ? <span className="admin-reminder-by">{by}</span> : null}
      </span>
      <button
        ref={trigger}
        type="button"
        className={`admin-reminder-icon${open ? " is-open" : ""}`}
        aria-label="Registrar recordatorio"
        aria-expanded={open}
        title="Registrar recordatorio"
        disabled={busy}
        onClick={toggle}
      >
        <CalendarCheckIcon />
      </button>
      {open ? (
        <div ref={pop} className="admin-reminder-pop" role="dialog" aria-label="Registrar recordatorio" style={{ top: place.top, left: place.left }}>
          <label>
            <span>Fecha del recordatorio</span>
            <input type="date" value={day} max={today} autoFocus onChange={(event) => setDay(event.target.value)} />
          </label>
          <button
            type="button"
            className="admin-btn"
            disabled={!day}
            onClick={() => {
              setOpen(false);
              onLog(day);
            }}
          >
            Registrar
          </button>
        </div>
      ) : null}
    </div>
  );
}

function NameSticker({
  name,
  busy,
  onRename,
}: {
  name: string;
  busy: boolean;
  onRename: (displayName: string) => Promise<void>;
}) {
  const [value, setValue] = useState(name);
  const revert = useRef(false);

  useEffect(() => setValue(name), [name]);

  function commit() {
    const next = value.trim();
    if (!next || next === name.trim()) {
      setValue(name);
      return;
    }
    void onRename(next).catch(() => setValue(name));
  }

  return (
    <input
      className="admin-sticker"
      aria-label="Nombre en la invitación"
      value={value}
      disabled={busy}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (revert.current) {
          revert.current = false;
          setValue(name);
          return;
        }
        commit();
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          revert.current = true;
          setValue(name);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

function GuestTags({ side, kind }: { side: "maru" | "fer" | null; kind: "familia" | "amigos" | null }) {
  if (!side && !kind) return null;
  return (
    <span className="admin-tags">
      {side ? <i className={`is-${side}`}>{side === "maru" ? "Maru" : "Fer"}</i> : null}
      {kind ? <i className={`is-${kind}`}>{kind === "familia" ? "Familia" : "Amigos"}</i> : null}
    </span>
  );
}

function SettingsForm({
  settings,
  onSettings,
}: {
  settings: PaymentSettings;
  onSettings: (settings: PaymentSettings) => void;
}) {
  const [draft, setDraft] = useState(settings);
  const [saved, setSaved] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    await adminSaveSettings(draft);
    onSettings(draft);
    setSaved(true);
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)}>
      {(
        [
          ["clpName", "CLP nombre"],
          ["clpRut", "CLP RUT"],
          ["clpBank", "CLP banco"],
          ["clpAccountType", "CLP tipo"],
          ["clpAccountNumber", "CLP cuenta"],
          ["clpEmail", "CLP email"],
          ["interacName", "Interac nombre"],
          ["interacEmail", "Interac email"],
          ["zelleName", "Zelle nombre"],
          ["zelleContact", "Zelle contacto"],
          ["wiseEmail", "Wise email"],
        ] as const
      ).map(([key, label]) => (
        <label className="admin-field" key={key}>
          <span>{label}</span>
          <input value={draft[key]} onChange={(event) => setDraft((current) => ({ ...current, [key]: event.target.value }))} />
        </label>
      ))}
      <label className="admin-check">
        <input
          type="checkbox"
          checked={draft.interacAutodeposit}
          onChange={(event) => setDraft((current) => ({ ...current, interacAutodeposit: event.target.checked }))}
        />
        <span>Interac autodeposit</span>
      </label>
      <label className="admin-field">
        <span>USD → CLP</span>
        <input
          type="number"
          value={draft.usdToClp}
          onChange={(event) => setDraft((current) => ({ ...current, usdToClp: Number(event.target.value) }))}
        />
      </label>
      <label className="admin-field">
        <span>USD → CAD</span>
        <input
          type="number"
          step="0.01"
          value={draft.usdToCad}
          onChange={(event) => setDraft((current) => ({ ...current, usdToCad: Number(event.target.value) }))}
        />
      </label>
      <button className="admin-btn" type="submit">
        Guardar datos
      </button>
      {saved ? <p className="admin-notice">Guardado</p> : null}
    </form>
  );
}
