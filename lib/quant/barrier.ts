/**
 * Operação com take e stop num prazo: qual barreira o preço toca primeiro.
 *
 * Em log-preço, Y_t = μ·t + s·W_t com t ∈ [0, 1] (o prazo inteiro), variância
 * total s² e tendência total μ. Resolvemos a equação de Kolmogorov regressiva
 *   ∂u/∂τ = μ·∂u/∂y + ½s²·∂²u/∂y²
 * entre as barreiras por Crank-Nicolson (com passos implícitos iniciais de
 * Rannacher para amortecer a condição inicial descontínua). Três soluções:
 *   - P(take antes do stop e do prazo): u = 1 no take, 0 no stop, 0 no início;
 *   - P(stop antes do take e do prazo): simétrico;
 *   - preço de saída esperado: barreira tocada, ou o preço no fim do prazo.
 * Determinístico, sem Monte Carlo.
 */
const GRID = 600;
const STEPS = 600;
/** Barreiras além de 12 desvios são tratadas como inalcançáveis. */
const FAR = 12;

function solve(
  lower: number,
  upper: number,
  mu: number,
  s: number,
  init: (y: number) => number,
  atLower: number,
  atUpper: number,
  n = GRID,
  steps = STEPS,
) {
  const STEPS_ = steps,
    dx = (upper - lower) / n;
  const a = (0.5 * s * s) / (dx * dx),
    b = mu / (2 * dx);
  const lo = a - b,
    di = -2 * a,
    up = a + b;
  let u = new Float64Array(n + 1);
  for (let i = 1; i < n; i++) u[i] = init(lower + i * dx);
  u[0] = atLower;
  u[n] = atUpper;
  const dt = 1 / STEPS_;
  const sub = new Float64Array(n + 1),
    main = new Float64Array(n + 1),
    sup = new Float64Array(n + 1),
    rhs = new Float64Array(n + 1);
  for (let step = 0; step < STEPS_; step++) {
    // Rannacher: 4 passos implícitos (θ = 1), depois Crank-Nicolson (θ = ½).
    const theta = step < 4 ? 1 : 0.5;
    for (let i = 1; i < n; i++) {
      const Au = lo * u[i - 1] + di * u[i] + up * u[i + 1];
      rhs[i] = u[i] + (1 - theta) * dt * Au;
      sub[i] = -theta * dt * lo;
      main[i] = 1 - theta * dt * di;
      sup[i] = -theta * dt * up;
    }
    rhs[1] -= sub[1] * atLower;
    rhs[n - 1] -= sup[n - 1] * atUpper;
    // Algoritmo de Thomas.
    const next = new Float64Array(n + 1);
    next[0] = atLower;
    next[n] = atUpper;
    const c = new Float64Array(n + 1),
      d = new Float64Array(n + 1);
    c[1] = sup[1] / main[1];
    d[1] = rhs[1] / main[1];
    for (let i = 2; i < n; i++) {
      const m = main[i] - sub[i] * c[i - 1];
      c[i] = sup[i] / m;
      d[i] = (rhs[i] - sub[i] * d[i - 1]) / m;
    }
    next[n - 1] = d[n - 1];
    for (let i = n - 2; i >= 1; i--) next[i] = d[i] - c[i] * next[i + 1];
    u = next;
  }
  // Valor em y = 0 por interpolação linear.
  const x = -lower / dx,
    i = Math.min(n - 1, Math.max(0, Math.floor(x))),
    w = x - i;
  return u[i] * (1 - w) + u[i + 1] * w;
}

export type Trade = {
  side: "compra" | "venda";
  take: number;
  stop: number;
  /** P(take antes do stop e dentro do prazo). */
  takeFirst: number;
  /** P(stop antes do take e dentro do prazo). */
  stopFirst: number;
  /** P(nenhum dos dois até o prazo). */
  neither: number;
  /** P(sair no lucro): take, ou fim do prazo acima da entrada (na direção da operação). */
  profit: number;
  /** Ganho e perda por unidade, em USD, nos níveis informados. */
  gain: number;
  loss: number;
  /** Relação ganho : perda (ganho ÷ perda). */
  reward: number;
  /** Probabilidade de take que empata, ignorando o prazo: perda ÷ (ganho + perda). */
  breakeven: number;
  /** Expectativa por unidade (USD), incluindo saídas no fim do prazo. */
  expected: number;
  /** Expectativa em múltiplos do risco (R = perda no stop). */
  expectedR: number;
};

/**
 * Probabilidades da operação. `s` e `m` são o desvio e a média do log-retorno
 * no prazo (os mesmos do modelo principal). Compra quando o take está acima
 * do preço e o stop abaixo; venda no caso inverso.
 */
export function trade(
  start: number,
  take: number,
  stop: number,
  s: number,
  m: number,
  /** Grade menor para buscas (≈ 10x mais rápida, erro < 0,5 p.p.). */
  quick = false,
): Trade {
  const n = quick ? 160 : GRID,
    k = quick ? 160 : STEPS;
  if (
    ![start, take, stop, s].every((x) => Number.isFinite(x) && x > 0) ||
    !Number.isFinite(m)
  )
    throw Error("Parâmetros inválidos");
  const dir = take > start ? 1 : -1;
  if ((stop - start) * dir >= 0 || take === start)
    throw Error("Take e stop precisam ficar em lados opostos do preço");
  // Coordenada orientada: y > 0 é a direção do take.
  const upper = dir * Math.log(take / start),
    lower = dir * Math.log(stop / start),
    mu = dir * m;
  const hiCap = Math.min(upper, FAR * s),
    loCap = Math.max(lower, -FAR * s);
  const priceAt = (y: number) => start * Math.exp(dir * y);
  const takeFirst =
    upper > FAR * s ? 0 : solve(loCap, hiCap, mu, s, () => 0, 0, 1, n, k);
  const stopFirst =
    lower < -FAR * s ? 0 : solve(loCap, hiCap, mu, s, () => 0, 1, 0, n, k);
  const exit = solve(
    loCap,
    hiCap,
    mu,
    s,
    priceAt,
    priceAt(loCap),
    priceAt(hiCap),
    n,
    k,
  );
  const profit = solve(loCap, hiCap, mu, s, (y) => (y > 0 ? 1 : 0), 0, 1, n, k);
  const gain = Math.abs(take - start),
    loss = Math.abs(start - stop);
  const expected = dir * (exit - start);
  const clamp = (p: number) => Math.min(1, Math.max(0, p));
  const tf = clamp(takeFirst),
    sf = clamp(stopFirst);
  return {
    side: dir > 0 ? "compra" : "venda",
    take,
    stop,
    takeFirst: tf,
    stopFirst: sf,
    neither: clamp(1 - tf - sf),
    profit: clamp(profit),
    gain,
    loss,
    reward: gain / loss,
    breakeven: loss / (gain + loss),
    expected,
    expectedR: expected / loss,
  };
}

/**
 * Operação sem prazo: termina só no take ou no stop.
 * Para o log-preço com tendência μ e variância σ² por unidade de tempo
 * (aqui, por "escala" de `hours` horas, com m e s do modelo), a chance de
 * tocar a barreira superior a > 0 antes da inferior −b é
 *   P = (1 − e^{−2θb}) / (e^{2θa} − e^{−2θb}) · e^{2θa}  com θ = μ/σ²,
 * e P = b / (a + b) sem tendência. O tempo médio até a saída vem de
 * E[X_τ] = μ·E[τ] (ou a·b/σ² sem tendência).
 */
export function openTrade(
  start: number,
  take: number,
  stop: number,
  s: number,
  m: number,
  /** Horas de mercado que correspondem a (s, m). */
  hours: number,
): Trade & { hours: number } {
  if (
    ![start, take, stop, s, hours].every((x) => Number.isFinite(x) && x > 0) ||
    !Number.isFinite(m)
  )
    throw Error("Parâmetros inválidos");
  const dir = take > start ? 1 : -1;
  if ((stop - start) * dir >= 0 || take === start)
    throw Error("Take e stop precisam ficar em lados opostos do preço");
  const a = Math.abs(Math.log(take / start)),
    b = Math.abs(Math.log(stop / start));
  const mu = dir * m,
    v = s * s;
  const theta = mu / v;
  let p: number;
  if (Math.abs(theta * (a + b)) < 1e-9) p = b / (a + b);
  else {
    // Forma estável: P = (1 − e^{2θb}) / (e^{−2θa} − e^{2θb}).
    const ea = Math.exp(-2 * theta * a),
      eb = Math.exp(2 * theta * b);
    p = (1 - eb) / (ea - eb);
  }
  p = Math.min(1, Math.max(0, p));
  // Tempo médio em unidades da escala, convertido em horas.
  const units =
    Math.abs(mu) * (a + b) < 1e-9 * v
      ? (a * b) / v
      : (a * p - b * (1 - p)) / mu;
  const gain = Math.abs(take - start),
    loss = Math.abs(start - stop);
  const expected = p * gain - (1 - p) * loss;
  return {
    side: dir > 0 ? "compra" : "venda",
    take,
    stop,
    takeFirst: p,
    stopFirst: 1 - p,
    neither: 0,
    profit: p,
    gain,
    loss,
    reward: gain / loss,
    breakeven: loss / (gain + loss),
    expected,
    expectedR: expected / loss,
    hours: Math.max(0, units) * hours,
  };
}
