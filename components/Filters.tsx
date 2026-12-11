import type { Entry } from "../lib/types";
import { normalize, portuguese, topic } from "../lib/pt";
import { DateTime } from "luxon";
import { zone } from "../lib/config";
export const empty = {
  q: "",
  from: "",
  to: "",
  source: "",
  kind: "",
  state: "",
  reverse: false,
};
export type Criteria = typeof empty;
export function filtered(items: Entry[], f: Criteria, now: number) {
  const low = f.from ? +DateTime.fromISO(f.from, { zone }) : -Infinity;
  const high = f.to
    ? +DateTime.fromISO(f.to, { zone }).plus({ days: 1 })
    : Infinity;
  const words = normalize(f.q.trim()).split(/\s+/);
  return items.filter((e) => {
    if (e.time < low || e.time >= high || (f.source && e.agency !== f.source))
      return false;
    if (f.kind && (e.agency === "Fed" ? topic(e.title) : e.tag) !== f.kind)
      return false;
    if (f.state && (e.time < now ? "Vencidos" : "Futuros") !== f.state)
      return false;
    if (!f.q.trim()) return true;
    const text = normalize([e.title, portuguese(e), e.tag, e.agency].join(" "));
    return words.every((w) => text.includes(w));
  });
}
export function Filters({
  fed = false,
  value: f,
  onChange: set,
}: {
  fed?: boolean;
  value: Criteria;
  onChange: (v: Criteria) => void;
}) {
  const count = Object.values(f).filter(Boolean).length;
  function menu(
    key: "source" | "kind" | "state",
    name: string,
    options: string[],
  ) {
    return (
      <select
        aria-label={name}
        value={f[key]}
        onChange={(e) => set({ ...f, [key]: e.target.value })}
      >
        <option value="">{name}</option>
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  return (
    <details className="advanced">
      <summary>
        Filtros{" "}
        {count
          ? "· " + count + (count === 1 ? " ativo" : " ativos")
          : "e busca"}
      </summary>
      <div>
        <input
          type="search"
          aria-label={fed ? "Buscar notícias" : "Buscar eventos"}
          placeholder="Buscar por palavras…"
          value={f.q}
          onChange={(e) => set({ ...f, q: e.target.value })}
        />
        {fed ? (
          menu("kind", "Todos os temas", [
            "Atas",
            "Taxa de desconto",
            "Comunicados",
            "Projeções",
            "Outros",
          ])
        ) : (
          <>
            {menu("source", "Todas as fontes", ["BLS", "BEA"])}
            {menu("kind", "Indicadores", [
              "CPI",
              "PPI",
              "PIB",
              "PCE",
              "Emprego",
            ])}
            {menu("state", "Situação", ["Futuros", "Vencidos"])}
          </>
        )}
        <label>
          De{" "}
          <input
            type="date"
            value={f.from}
            onChange={(e) => set({ ...f, from: e.target.value })}
          />
        </label>
        <label>
          Até{" "}
          <input
            type="date"
            value={f.to}
            onChange={(e) => set({ ...f, to: e.target.value })}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={f.reverse}
            onChange={(e) => set({ ...f, reverse: e.target.checked })}
          />{" "}
          Inverter ordem
        </label>
        <button onClick={() => set(empty)}>Limpar filtros</button>
      </div>
    </details>
  );
}
