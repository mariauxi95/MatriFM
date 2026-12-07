import { useEffect, useRef, useState, type FormEvent } from "react";
import type { BohemiaAccount, BohemiaPayment } from "../../lib/sheets";
import type { Currency } from "../../types";

const CURRENCIES: Currency[] = ["USD", "CLP", "CAD", "EUR"];

/** Quick dialog to enter or edit what an invitation paid for the stay, and where the money is. */
export function BohemiaPaymentDialog({
  title,
  existing,
  accounts,
  onSave,
  onRemove,
  onAddAccount,
  onRenameAccount,
  onClose,
}: {
  title: string;
  /** Undefined while the invitation is not marked as paid. */
  existing: BohemiaPayment | undefined;
  accounts: BohemiaAccount[];
  onSave: (payment: BohemiaPayment) => Promise<void>;
  onRemove: () => Promise<void>;
  onAddAccount: (name: string) => Promise<BohemiaAccount>;
  onRenameAccount: (id: string, name: string) => Promise<void>;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState(existing?.amount != null ? String(existing.amount) : "");
  const [currency, setCurrency] = useState<Currency>(existing?.currency ?? "USD");
  const [accountId, setAccountId] = useState<string | null>(existing?.accountId ?? null);
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
  }, []);

  const selected = accounts.find((account) => account.id === accountId) ?? null;

  async function run(task: () => Promise<void>, failure: string) {
    setBusy(true);
    setError("");
    try {
      await task();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "";
      setError(/duplicate|unique/i.test(message) ? "Ya existe una cuenta con ese nombre." : failure);
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = amount.trim() === "" ? null : Number(amount.replace(",", "."));
    if (parsed !== null && (!Number.isFinite(parsed) || parsed < 0)) {
      setError("El monto no es válido.");
      return;
    }
    void run(async () => {
      await onSave({ amount: parsed, currency, accountId });
      onClose();
    }, "No se pudo guardar el pago.");
  }

  function addAccount() {
    const name = newName.trim();
    if (!name) return;
    void run(async () => {
      const created = await onAddAccount(name);
      setAccountId(created.id);
      setNewName("");
      setAdding(false);
    }, "No se pudo crear la cuenta.");
  }

  function renameAccount() {
    const name = nameDraft.trim();
    if (!selected || !name) return;
    void run(async () => {
      await onRenameAccount(selected.id, name);
      setRenaming(false);
    }, "No se pudo cambiar el nombre.");
  }

  return (
    <dialog ref={dialog} className="admin-pay-dialog" aria-label={`Pago de ${title}`} onClose={onClose} onCancel={onClose}>
      <form onSubmit={submit}>
        <h2>Pago de {title}</h2>

        <label className="admin-pay-field">
          <span>Monto pagado</span>
          <div className="admin-pay-amount">
            <input
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              placeholder="0"
              autoFocus
              aria-label="Monto pagado"
            />
            <select value={currency} onChange={(event) => setCurrency(event.target.value as Currency)} aria-label="Moneda">
              {CURRENCIES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
        </label>

        <fieldset className="admin-pay-field">
          <legend>¿Dónde está el dinero?</legend>
          <div className="admin-pay-accounts" role="radiogroup" aria-label="Cuenta">
            {accounts.map((account) => (
              <button
                key={account.id}
                type="button"
                role="radio"
                aria-checked={account.id === accountId}
                className={`admin-pay-account${account.id === accountId ? " is-on" : ""}`}
                onClick={() => {
                  setAccountId(account.id === accountId ? null : account.id);
                  setRenaming(false);
                }}
              >
                {account.name}
              </button>
            ))}
            {adding ? null : (
              <button type="button" className="admin-pay-account is-add" onClick={() => setAdding(true)}>
                + Nueva
              </button>
            )}
          </div>

          {selected && !renaming ? (
            <button
              type="button"
              className="admin-pay-link"
              onClick={() => {
                setNameDraft(selected.name);
                setRenaming(true);
              }}
            >
              Cambiar el nombre de “{selected.name}”
            </button>
          ) : null}

          {renaming ? (
            <div className="admin-pay-inline">
              <input
                value={nameDraft}
                onChange={(event) => setNameDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    renameAccount();
                  }
                }}
                aria-label="Nuevo nombre de la cuenta"
                autoFocus
              />
              <button type="button" className="admin-btn" disabled={busy || !nameDraft.trim()} onClick={renameAccount}>
                Cambiar
              </button>
              <button type="button" className="admin-btn admin-btn-ghost" onClick={() => setRenaming(false)}>
                Cancelar
              </button>
            </div>
          ) : null}

          {adding ? (
            <div className="admin-pay-inline">
              <input
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    addAccount();
                  }
                }}
                placeholder="Nombre de la cuenta"
                aria-label="Nombre de la cuenta nueva"
                autoFocus
              />
              <button type="button" className="admin-btn" disabled={busy || !newName.trim()} onClick={addAccount}>
                Agregar
              </button>
              <button type="button" className="admin-btn admin-btn-ghost" onClick={() => setAdding(false)}>
                Cancelar
              </button>
            </div>
          ) : null}
        </fieldset>

        {error ? <p className="admin-error">{error}</p> : null}

        <footer>
          {existing ? (
            <button
              type="button"
              className="admin-btn admin-btn-ghost admin-pay-remove"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await onRemove();
                  onClose();
                }, "No se pudo quitar el pago.")
              }
            >
              Quitar pago
            </button>
          ) : (
            <span />
          )}
          <div>
            <button type="button" className="admin-btn admin-btn-ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="admin-btn admin-btn-primary" disabled={busy}>
              {existing ? "Guardar" : "Marcar como pagado"}
            </button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
