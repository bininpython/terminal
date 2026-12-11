"use client";
import { useEffect, useState, useRef } from "react";
import { DateTime } from "luxon";
import {
  CalendarDays,
  Radio,
  ArrowUpRight,
  Clock3,
  Contrast,
} from "lucide-react";
import Chart from "../components/Chart";
import Prompt from "../components/Prompt";
import { brand, zone, agencies, sources } from "../lib/config";
import { period, status, type Filter } from "../lib/commands";
import type { Entry, Reports, Agency } from "../lib/types";

const tabs = ["Gráfico", "Agenda", "Feed"] as const;
const filters: Filter[] = ["Todos", "Hoje", "Semana"];
const fmt = (t: number, pattern: string) =>
  DateTime.fromMillis(t, { zone, locale: "pt-BR" }).toFormat(pattern);
const labels = { ok: "OK", offline: "Indisponível", stale: "Desatualizado" };
function Row({
  item,
  now,
  next,
}: {
  item: Entry;
  now: number;
  next?: boolean;
}) {
  const fed = item.agency === "Fed";
  return (
    <a
      className={"row " + (next ? "next" : "")}
      href={item.url}
      target="_blank"
      rel="noreferrer"
    >
      <div className="meta">
        {next && <strong>PRÓXIMA DISPONÍVEL</strong>}
        {item.tag && <b className="tag">{item.tag}</b>}
        {!fed && item.agency}
        <ArrowUpRight />
      </div>
      <div className="title">{item.title}</div>
      <time>{fmt(item.time, "dd LLL yyyy · HH:mm")}</time>
      <div className={item.time < now && !fed ? "past" : ""}>
        {status(item, now)}
      </div>
    </a>
  );
}
function fallback(prev: Reports | null) {
  return Object.fromEntries(
    agencies.map((a) => [
      a,
      prev?.[a].checked
        ? { ...prev[a], state: "stale" }
        : { state: "offline", checked: null, items: [] },
    ]),
  ) as Reports;
}
function Clock() {
  const [time, setTime] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return time ? fmt(time, "HH:mm:ss") : "--:--:--";
}
export default function Home() {
  const [data, update] = useState<Reports | null>(null),
    [now, tick] = useState(0);
  const [tab, select] = useState<(typeof tabs)[number]>("Gráfico"),
    [filter, choose] = useState<Filter>("Todos"),
    [contrast, theme] = useState(false);
  const [event, search] = useState("");
  const list = useRef<HTMLDivElement>(null),
    feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    async function refresh() {
      try {
        const res = await fetch("/api/macro", {
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw Error();
        const reports: Reports = await res.json();
        if (active)
          update((prev) => {
            for (const a of agencies)
              if (reports[a].state === "offline" && prev?.[a].checked)
                reports[a] = { ...prev[a], state: "stale" };
            return reports;
          });
      } catch {
        if (active) update(fallback);
      }
    }
    const init = setTimeout(() => {
      tick(Math.floor(Date.now() / 60000) * 60000);
      try {
        const f = filters.find((x) => x === localStorage.getItem("filter"));
        if (f) choose(f);
        theme(localStorage.getItem("contrast") === "true");
      } catch {}
      refresh();
    }, 0);
    const clock = setInterval(
        () => tick(Math.floor(Date.now() / 60000) * 60000),
        1000,
      ),
      poll = setInterval(refresh, 60000);
    return () => {
      active = false;
      clearTimeout(init);
      clearInterval(clock);
      clearInterval(poll);
    };
  }, []);
  function save(key: string, value: string) {
    try {
      localStorage.setItem(key, value);
    } catch {}
  }
  const events = [...(data?.BLS.items || []), ...(data?.BEA.items || [])].sort(
    (a, b) => a.time - b.time || Number(!!b.tag) - Number(!!a.tag),
  );
  const next = events.find((e) => e.time >= now);
  const rows = event
    ? events.filter((e) => e.tag === event)
    : period(events, now, filter);
  const ordered = [
    ...rows.filter((e) => e.time >= now),
    ...rows.filter((e) => e.time < now).reverse(),
  ];
  function change(f: Filter) {
    choose(f);
    search("");
    save("filter", f);
    list.current?.scrollTo(0, 0);
  }
  function source(a: Agency) {
    const report = data?.[a];
    return (
      <a
        key={a}
        href={sources[a].home}
        target="_blank"
        rel="noreferrer"
        className={report?.state}
      >
        {a} · {report ? labels[report.state] : "Consultando"}
        {report?.checked ? " · " + fmt(report.checked, "dd/MM HH:mm") : ""}
      </a>
    );
  }
  return (
    <main className={contrast ? "contrast" : ""}>
      <header>
        <h1>
          <svg viewBox="0 0 36 32" aria-hidden>
            <path
              fill="currentColor"
              d="M0 30 16 2h5L5 30zm10 0L22 9l13 21h-7l-6-11-3 5h4l3 6z"
            />
          </svg>
          {brand}
        </h1>
        <strong>XAUUSD</strong>
        <div className="health">
          {agencies.map((a) => (
            <span key={a} className={data?.[a].state}>
              {a} {data ? labels[data[a].state] : "…"}
            </span>
          ))}
        </div>
        <div className="clock">
          <Clock3 />
          <Clock /> <small>Brasília</small>
        </div>
        <button
          aria-label="Alto contraste"
          aria-pressed={contrast}
          onClick={() => {
            theme(!contrast);
            save("contrast", String(!contrast));
          }}
        >
          <Contrast />
        </button>
      </header>
      <nav>
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
            {t}
          </button>
        ))}
      </nav>
      <div className="panels">
        <section className={tab === "Agenda" ? "active" : ""}>
          <h2>
            <CalendarDays /> Agenda econômica
          </h2>
          <div className="filters">
            {filters.map((f) => (
              <button
                key={f}
                aria-pressed={!event && filter === f}
                onClick={() => change(f)}
              >
                {f}
              </button>
            ))}
            {event && <b>{event}</b>}
          </div>
          <div className="scroll" ref={list}>
            {next && !rows.includes(next) && !event && (
              <div className="outside">
                Próxima fora do filtro · {fmt(next.time, "dd/MM HH:mm")}
                <br />
                {next.title}
              </div>
            )}
            {!rows.length && (
              <div className="empty">
                {data
                  ? "Sem eventos nas agendas disponíveis para este filtro."
                  : "Consultando agendas…"}
              </div>
            )}
            {ordered.map((e) => (
              <Row
                key={e.agency + e.time + e.title}
                item={e}
                now={now}
                next={e === next}
              />
            ))}
          </div>
          <div className="checks">
            Última consulta bem-sucedida{source("BLS")}
            {source("BEA")}
          </div>
        </section>
        <section className={"chart " + (tab === "Gráfico" ? "active" : "")}>
          <Chart />
        </section>
        <section className={tab === "Feed" ? "active" : ""}>
          <h2>
            <Radio /> Comunicados <b className="tag">FED</b>
          </h2>
          <div className="scroll" ref={feed}>
            {!data?.Fed.items.length && (
              <div className="empty">
                {data ? "Fed indisponível" : "Consultando Fed…"}
              </div>
            )}
            {data?.Fed.items.map((e) => (
              <Row key={e.url} item={e} now={now} />
            ))}
          </div>
          <div className="checks">
            Última consulta bem-sucedida{source("Fed")}
          </div>
        </section>
      </div>
      <Prompt
        run={(cmd) => {
          if (cmd === "feed fed") {
            select("Feed");
            feed.current?.scrollTo(0, 0);
            return "Fed · Política monetária";
          }
          if (cmd.startsWith("agenda")) {
            select("Agenda");
            change(cmd.endsWith("hoje") ? "Hoje" : "Semana");
            return cmd + " · Brasília";
          }
          if (cmd.startsWith("evento")) {
            const tag = cmd.slice(-3).toUpperCase();
            const matches = events.filter((e) => e.tag === tag);
            const match = matches.find((e) => e.time >= now) || matches.at(-1);
            select("Agenda");
            search(tag);
            list.current?.scrollTo(0, 0);
            if (!match)
              return data
                ? "Sem registros de " +
                    tag +
                    " nas agendas disponíveis. Confira o status das fontes."
                : "Agendas em consulta. Repita o comando após a carga.";
            window.open(match.url, "_blank", "noopener,noreferrer");
            return (
              tag +
              " · " +
              fmt(match.time, "dd/MM/yyyy HH:mm") +
              " · " +
              status(match, now) +
              " · Sem confirmação de publicação. Link na agenda."
            );
          }
          select("Gráfico");
          return "XAUUSD · OANDA / TradingView";
        }}
      />
    </main>
  );
}
