import type { Metadata } from "next";
import { Breadcrumb } from "@/components/breadcrumb";
import { Container } from "@/components/container";
import { IceFactoryGame } from "@/components/ice-factory-game";

export const metadata: Metadata = {
  title: "極地漁廠大亨（中一）",
  description:
    "中一地理溫習遊戲：操作角色破冰捕魚、升級漁廠與武器，答題溫習香港市區土地利用、商業中心區及城市問題（單元 1.1–5.4）。",
};

export default function S1IceFactoryPage() {
  return (
    <Container className="py-6 sm:py-10">
      <Breadcrumb
        items={[
          { href: "/", label: "首頁" },
          { href: "/s1", label: "中一地理" },
          { label: "極地漁廠大亨" },
        ]}
      />
      <IceFactoryGame grade="s1" />
    </Container>
  );
}
