import { brand } from "../lib/config";
import "./style.css";
export const metadata = {
  title: brand,
  description:
    "Ouro, agenda econômica americana e comunicados do Fed em horário de Brasília.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
