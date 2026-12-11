import { useState } from "react";
import { Download } from "lucide-react";
export default function Excel({
  mode = "manual",
  compact = false,
}: {
  mode?: string;
  compact?: boolean;
}) {
  const [busy, set] = useState(false),
    [message, warn] = useState("");
  const label =
    mode === "all"
      ? "Todos os modos"
      : mode === "auto"
        ? "Auto 30 min"
        : "Manual";
  async function download() {
    set(true);
    warn("");
    try {
      const { allRecords, sheetRows } = await import("../lib/excel");
      const records = await allRecords(mode, async (page) => {
        const res = await fetch(
          "/api/historico?asset=all&mode=" + mode + "&page=" + page,
          { cache: "no-store", signal: AbortSignal.timeout(15000) },
        );
        if (!res.ok) throw Error();
        return res.json();
      });
      if (!records.length) {
        warn("Sem registros nesse modo.");
        return;
      }
      const { default: write } = await import("write-excel-file/browser");
      await write(sheetRows(records), {
        fontSize: 10,
        fontFamily: "Calibri",
        worker: false,
      }).toFile("Aurum-Ouro-BTC-" + mode + ".xlsx");
    } catch (error) {
      console.warn("Excel", error);
      warn("Não foi possível exportar o histórico completo. Tente novamente.");
    } finally {
      set(false);
    }
  }
  return (
    <div className="excel">
      <button
        disabled={busy}
        onClick={download}
        title={"Exportar ouro e BTC · " + label}
      >
        <Download size={14} />
        {busy
          ? "Preparando…"
          : compact
            ? "Excel"
            : "Excel · Ouro e BTC · " + label}
      </button>
      {message && <small role="alert">{message}</small>}
    </div>
  );
}
