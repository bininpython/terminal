import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, ChevronRight, CircleHelp, X } from "lucide-react";
import { commands, parse, suggest } from "../lib/commands";
type Cmd = (typeof commands)[number];
export default function Prompt({ run }: { run: (cmd: Cmd) => string }) {
  const [value, set] = useState(""),
    [message, say] = useState(""),
    [show, toggle] = useState(false);
  const history = useRef<string[]>([]),
    cursor = useRef(0),
    input = useRef<HTMLInputElement>(null);
  const options = suggest(value);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("history") || "[]");
      if (Array.isArray(saved))
        history.current = saved
          .filter((s) => typeof s === "string" && parse(s))
          .slice(0, 50);
    } catch {}
    function focus(e: KeyboardEvent) {
      if (e.key === "/" && e.target !== input.current) {
        e.preventDefault();
        input.current?.focus();
      }
      if (e.key === "Escape") {
        toggle(false);
        say("");
      }
    }
    window.addEventListener("keydown", focus);
    return () => window.removeEventListener("keydown", focus);
  }, []);
  function execute(raw: string) {
    const cmd = parse(raw);
    if (!cmd) {
      say("Comando desconhecido. Tente " + suggest(raw).join(" · "));
      toggle(true);
      return;
    }
    history.current = [cmd, ...history.current].slice(0, 50);
    try {
      localStorage.setItem("history", JSON.stringify(history.current));
    } catch {}
    cursor.current = 0;
    set("");
    toggle(cmd === "ajuda");
    say(
      cmd === "limpar"
        ? ""
        : cmd === "ajuda"
          ? "Escolha um comando ou digite no terminal"
          : run(cmd),
    );
    input.current?.focus();
  }
  return (
    <footer>
      {(message || show) && (
        <aside aria-live="polite">
          <button
            className="close"
            aria-label="Fechar"
            onClick={() => {
              say("");
              toggle(false);
            }}
          >
            <X />
          </button>
          {message}
          {show && (
            <div>
              {options.map((c) => (
                <button key={c} onClick={() => execute(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </aside>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          execute(value);
        }}
      >
        <ChevronRight />
        <input
          ref={input}
          aria-label="Comando"
          placeholder="Digite um comando…"
          autoComplete="off"
          spellCheck={false}
          value={value}
          onChange={(e) => {
            set(e.target.value);
            toggle(!!e.target.value);
            say("");
            cursor.current = 0;
          }}
          onKeyDown={(e) => {
            if (
              e.key === "Tab" &&
              !e.shiftKey &&
              value &&
              options[0] !== value &&
              show
            ) {
              e.preventDefault();
              set(options[0]);
              toggle(false);
            }
            if (["ArrowUp", "ArrowDown"].includes(e.key)) {
              e.preventDefault();
              cursor.current = Math.max(
                0,
                Math.min(
                  history.current.length,
                  cursor.current + (e.key === "ArrowUp" ? 1 : -1),
                ),
              );
              set(history.current[cursor.current - 1] || "");
              toggle(false);
              say("");
            }
          }}
        />
        <span>
          <kbd>/</kbd> Focar <kbd>Tab</kbd> Completar <kbd>↑↓</kbd> Histórico
        </span>
        <button type="button" onClick={() => execute("ajuda")}>
          <CircleHelp /> Ajuda
        </button>
        <button aria-label="Executar">
          <CornerDownLeft />
        </button>
      </form>
    </footer>
  );
}
