import type { Entry } from "./types";
const series: [string, string][] = [
  ["personal income and outlays", "Renda e gastos pessoais"],
  ["consumer price index", "Índice de preços ao consumidor"],
  ["producer price index", "Índice de preços ao produtor"],
  ["employment situation", "Relatório de emprego"],
  ["job openings", "Vagas de emprego e rotatividade"],
  ["real earnings", "Rendimentos reais"],
  ["import and export", "Preços de importação e exportação"],
  ["employment cost", "Índice de custo do trabalho"],
  ["productivity", "Produtividade e custos"],
  ["unemployment", "Desemprego"],
  ["gdp (third", "PIB (3ª estimativa), setores, lucros e dados estaduais"],
  ["gdp (second", "PIB (2ª estimativa)"],
  ["gdp (advance", "PIB (estimativa preliminar)"],
  ["by county", "PIB e renda pessoal por condado"],
  ["gross domestic product by state", "PIB e renda pessoal por estado"],
  ["gross domestic product for puerto", "PIB de Porto Rico"],
  ["gross domestic product", "Produto interno bruto"],
  ["trade in goods", "Comércio internacional de bens e serviços dos EUA"],
  [
    "international transactions and investment",
    "Transações e posição de investimento internacional dos EUA",
  ],
  ["international transactions", "Transações internacionais dos EUA"],
  ["international investment", "Posição de investimento internacional dos EUA"],
  [
    "experimental quarterly",
    "Gastos trimestrais do consumidor por estado (experimental)",
  ],
  ["real consumer", "Consumo e renda pessoal reais por estado"],
  ["real personal consumption", "Consumo e renda pessoal reais por estado"],
  [
    "affiliates of foreign",
    "Filiais americanas de multinacionais estrangeiras",
  ],
  ["multinational enterprises", "Atividades das multinacionais americanas"],
  ["arts and cultural", "Conta satélite de artes e cultura"],
  ["new foreign direct", "Novos investimentos estrangeiros diretos nos EUA"],
  ["direct investment", "Investimento direto por país e setor"],
  [
    "distribution of state",
    "Distribuição da renda pessoal estadual (protótipo)",
  ],
  ["distribution of u.s.", "Distribuição da renda pessoal nos EUA"],
  ["research and development", "Pesquisa e desenvolvimento (experimental)"],
  ["super intelligence", "Estatísticas experimentais de superinteligência"],
  ["global value", "Cadeias globais de valor"],
  ["integrated bea", "Conta integrada de produção por setor do BEA e BLS"],
  ["marine economy", "Conta satélite da economia marítima"],
  ["outdoor recreation", "Economia da recreação ao ar livre"],
  ["services supplied", "Serviços prestados por filiais"],
  ["space economy", "Conta satélite da economia espacial"],
  ["trade in value", "Comércio em valor adicionado"],
  ["travel and tourism", "Conta satélite de viagens e turismo"],
  ["household production", "Produção doméstica nos EUA"],
  ["trade in services", "Comércio de serviços dos EUA"],
];
const months =
  "january february march april may june july august september october november december".split(
    " ",
  );
const names =
  "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(
    " ",
  );
export function topic(title: string) {
  if (/discount rate/i.test(title)) return "Taxa de desconto";
  if (/minutes/i.test(title)) return "Atas";
  if (/projections/i.test(title)) return "Projeções";
  if (/statement/i.test(title)) return "Comunicados";
  return "Outros";
}
export function portuguese(e: Entry) {
  const s = e.title.toLowerCase();
  const year = s.match(/\b20\d\d\b/)?.[0] || "";
  const month = months.findIndex((m) => s.includes(m));
  if (e.agency === "Fed") {
    const days = s.match(/\b\d{1,2}[-–]\d{1,2}\b/)?.[0]?.replace(/[-–]/, " e ");
    const date =
      days && month >= 0
        ? " · " + days + " de " + names[month] + (year ? " de " + year : "")
        : "";
    switch (topic(s)) {
      case "Taxa de desconto":
        return (
          "Atas das reuniões do Fed sobre a taxa de desconto" +
          (s.includes("meetings on ")
            ? " · " +
              s
                .split("meetings on ")[1]
                .replace(/,? and /g, " e ")
                .replace(/([a-z]+) (\d{1,2})\b/g, (all, m, d) =>
                  months.includes(m)
                    ? d + " de " + names[months.indexOf(m)]
                    : all,
                )
                .replace(/, (\d{4})$/, " de $1")
            : year
              ? " · " + year
              : "")
        );
      case "Atas":
        return "Ata da reunião do FOMC" + date;
      case "Projeções":
        return "Fed e FOMC divulgam projeções econômicas" + date;
      case "Comunicados":
        return "Fed divulga comunicado do FOMC";
      default:
        return s.includes("schedule")
          ? "Fed revisa calendário provisório de reuniões do FOMC em " + year
          : s.includes("task forces")
            ? "Fed anuncia líderes e objetivos dos grupos de trabalho sobre política monetária"
            : "Novidade de política monetária do Fed";
    }
  }
  const base = series.find(([key]) => s.includes(key))?.[1];
  if (!base)
    return "Divulgação econômica do " + e.agency + " · veja o título original";
  const quarter = s.match(/(\d)(st|nd|rd|th) quarter/)?.[1];
  const ref = quarter
    ? quarter + "º trimestre"
    : month >= 0
      ? names[month]
      : "";
  const annual = s.includes("annual update")
    ? "atualização anual"
    : s.includes("and annual") || s.includes("and year")
      ? "acumulado anual"
      : "";
  const extra = s.includes("second estimate) and corporate")
    ? " e lucros corporativos"
    : "";
  return (
    base +
    extra +
    ([ref, annual, year].filter(Boolean).length
      ? " · " + [ref, annual, year].filter(Boolean).join(" de ")
      : "")
  );
}
export function normalize(s: string) {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
