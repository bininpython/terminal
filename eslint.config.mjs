import next from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";
const config = [
  ...next,
  ...ts,
  { ignores: ["supabase/functions/**", ".next/**", "next-env.d.ts"] },
];
export default config;
