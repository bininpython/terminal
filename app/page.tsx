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

import { Board } from "../components/Board";
import Forecast from "../components/Forecast";
import Sniper, { type SniperResult } from "../components/Sniper";
import SniperOverlay from "../components/SniperOverlay";
import type { Asset, Panel } from "../lib/display";
import Gold from "../components/Gold";
import { Filters, filtered, empty } from "../components/Filters";
import { useNetworkTime } from "../components/useNetworkTime";
import { portuguese } from "../lib/pt";
const tabs = ["Gráfico", "Agenda", "Notícias", "Acertos"] as const;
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
      title={item.title}
      lang="pt-BR"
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
      <div className="title">{portuguese(item)}</div>
      <time>{fmt(item.time, "dd LLL yyyy · HH:mm")} BRT</time>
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
export default function Home() {
  const [data, update] = useState<Reports | null>(null);
  const { now, offline } = useNetworkTime();
  const [project, setProject] = useState<Panel | null>(null);
  const [asset, setAsset] = useState<Asset>("XAUUSD");
  // Operação Sniper marcada no gráfico principal (persiste até o prazo).
  const [operation, setOperation] = useState<SniperResult | null>(null);
  const [showOperation, setShowOperation] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = JSON.parse(
          localStorage.getItem("sniper-active") || "null",
        );
        if (saved && Date.now() < saved.time + saved.minutes * 60000 + 600000) {
          setOperation(saved);
          setAsset(saved.asset);
        }
      } catch {}
    }, 0);
    return () => clearTimeout(timer);
  }, []);
  function mark(r: SniperResult) {
    setOperation(r);
    setAsset(r.asset);
    select("Gráfico");
    setShowOperation(true);
    try {
      localStorage.setItem("sniper-active", JSON.stringify(r));
    } catch {}
  }
  const [agenda, setAgenda] = useState(empty),
    [news, setNews] = useState(empty);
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
      try {
        const f = filters.find((x) => x === localStorage.getItem("filter"));
        if (f) choose(f);
        theme(localStorage.getItem("contrast") === "true");
      } catch {}
      refresh();
    }, 0);
    const poll = setInterval(refresh, 60000);
    return () => {
      active = false;
      clearTimeout(init);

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
  const selected = filtered(events, agenda, now);
  const next = now ? selected.find((e) => e.time >= now) : undefined;
  const rows = !now
    ? []
    : event
      ? selected.filter((e) => e.tag === event)
      : filter === "Todos" &&
          (agenda.from || agenda.to || agenda.state === "Vencidos")
        ? selected
        : period(selected, now, filter);
  const ordered = [
    ...rows.filter((e) => e.time >= now),
    ...rows.filter((e) => e.time < now).reverse(),
  ];
  if (agenda.reverse) ordered.reverse();
  const articles = filtered(data?.Fed.items || [], news, now);
  if (news.reverse) articles.reverse();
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
        {report?.checked
          ? " · " + fmt(report.checked, "dd/MM HH:mm") + " BRT"
          : ""}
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
        <strong>{asset}</strong>
        <div className="health">
          {agencies.map((a) => (
            <span key={a} className={data?.[a].state}>
              {a} {data ? labels[data[a].state] : "…"}
            </span>
          ))}
        </div>
        <div
          className="clock"
          title={
            offline
              ? "Falha de sincronização com o servidor"
              : "Hora sincronizada pela rede"
          }
        >
          <Clock3 />
          <span title="Hora do servidor · Brasília">
            {now ? fmt(now, "HH:mm:ss") : offline ? "Sem hora" : "--:--:--"}
            {offline && now ? " *" : ""}
          </span>{" "}
          <small>Brasília</small>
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
          <Filters
            value={agenda}
            onChange={(v) => {
              setAgenda(v);
              search("");
              list.current?.scrollTo(0, 0);
              if (v === empty || v.from || v.to || v.state === "Vencidos")
                change("Todos");
            }}
          />
          <div className="scroll" ref={list}>
            {next &&
              !rows.includes(next) &&
              !event &&
              !agenda.from &&
              !agenda.to && (
                <div className="outside">
                  Próxima fora do filtro · {fmt(next.time, "dd/MM HH:mm")} BRT
                  <br />
                  {portuguese(next)}
                </div>
              )}
            {!rows.length && (
              <div className="empty">
                {!now
                  ? offline
                    ? "Hora da rede indisponível"
                    : "Sincronizando hora…"
                  : data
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
          <Chart
            key={asset}
            asset={asset}
            choose={setAsset}
            show={setProject}
            overlay={
              operation && operation.asset === asset && showOperation ? (
                <SniperOverlay
                  key={operation.time}
                  plan={operation}
                  now={offline ? 0 : now}
                  close={() => setShowOperation(false)}
                />
              ) : undefined
            }
          />
          {operation && operation.asset === asset && !showOperation && (
            <button
              className="showOperation"
              onClick={() => setShowOperation(true)}
            >
              ◎ Ver operação Sniper no gráfico
            </button>
          )}
          {asset === "XAUUSD" && (
            <details className="dailyPanel">
              <summary>Histórico diário do ouro</summary>
              <Gold />
            </details>
          )}
        </section>
        <div className="rightRail">
          <Board now={offline ? 0 : now} active={tab === "Acertos"} />
          <section className={tab === "Notícias" ? "active" : ""}>
            <h2>
              <Radio /> Comunicados <b className="tag">FED</b>
            </h2>
            <Filters
              fed
              value={news}
              onChange={(v) => {
                setNews(v);
                feed.current?.scrollTo(0, 0);
              }}
            />
            <div className="scroll" ref={feed}>
              {!articles.length && (
                <div className="empty">
                  {data?.Fed.items.length
                    ? "Nenhum comunicado corresponde aos filtros."
                    : data
                      ? "Fed indisponível"
                      : "Consultando Fed…"}
                </div>
              )}
              {articles.map((e) => (
                <Row key={e.url} item={e} now={now} />
              ))}
            </div>
            <div className="checks">
              Última consulta bem-sucedida{source("Fed")}
            </div>
          </section>
        </div>
      </div>
      <Sniper
        key={"sniper-" + asset}
        asset={asset}
        open={project === "sniper"}
        close={() => setProject(null)}
        onPlan={mark}
        now={offline ? 0 : now}
      />
      <Forecast
        key={asset}
        asset={asset}
        mode={project === "sniper" ? null : project}
        change={setProject}
        close={() => setProject(null)}

        now={offline ? 0 : now}
      />
      <Prompt
        run={(cmd) => {
          if (cmd === "acertos") {
            select("Acertos");
            return "";
          }
          if (cmd === "sniper") {
            select("Gráfico");
            setProject("sniper");
            return "";
          }
          if (cmd === "juros" || cmd === "fatores") {
            select("Acertos");
            return "Juros, Fed e volatilidade implícita · painel Acertos";
          }
          if (cmd === "historico" || cmd === "histórico") {
            setProject("log");
            return "";
          }
          if (["btc", "btcusd", "bitcoin"].includes(cmd)) {
            setAsset("BTCUSD");
            select("Gráfico");
            return "BTCUSD · Coinbase";
          }
          if (["simular", "auto", "previsao", "previsão"].includes(cmd)) {
            select("Gráfico");
            setProject(cmd === "simular" ? "manual" : "auto");
            return "";
          }
          if (cmd === "feed fed" || cmd === "notícias" || cmd === "noticias") {
            select("Notícias");
            setNews(empty);
            feed.current?.scrollTo(0, 0);
            return "Fed · Política monetária";
          }
          if (cmd.startsWith("agenda")) {
            select("Agenda");
            setAgenda(empty);
            change(cmd.endsWith("hoje") ? "Hoje" : "Semana");
            return cmd + " · Brasília";
          }
          if (cmd.startsWith("evento")) {
            if (!now) return "Aguardando a hora da rede.";
            setAgenda(empty);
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
              " BRT" +
              " · " +
              status(match, now) +
              " · Sem confirmação de publicação. Link na agenda."
            );
          }
          select("Gráfico");
          setAsset("XAUUSD");
          return "XAUUSD · OANDA / TradingView";
        }}
      />
    </main>
  );
}
