export const brand = "Aurum Terminal";
export const zone = "America/Sao_Paulo";
export const chart = {
  symbol: "OANDA:XAUUSD",
  interval: "15",
  url: "https://www.tradingview.com/chart/?symbol=OANDA%3AXAUUSD&interval=15",
  script:
    "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js",
};
export const sources = {
  BLS: {
    url: "https://www.bls.gov/schedule/news_release/bls.ics",
    home: "https://www.bls.gov/schedule/news_release/",
  },
  BEA: {
    url: "https://www.bea.gov/news/schedule/ics/online-calendar-subscription.ics",
    home: "https://www.bea.gov/news/schedule",
  },
  Fed: {
    url: "https://www.federalreserve.gov/feeds/press_monetary.xml",
    home: "https://www.federalreserve.gov/newsevents/pressreleases.htm",
  },
} as const;
export const agencies = ["BLS", "BEA", "Fed"] as const;
