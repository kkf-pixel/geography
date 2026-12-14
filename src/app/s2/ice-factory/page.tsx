import type { Metadata } from "next";
import { Breadcrumb } from "@/components/breadcrumb";
import { Container } from "@/components/container";
import { IceFactoryGame } from "@/components/ice-factory-game";

export const metadata: Metadata = {
  title: "極地漁廠大亨（中二）",
  description:
    "中二地理溫習遊戲：操作角色破冰捕魚、升級漁廠與武器，答題溫習產業及製造業、香港區位轉移與全球轉移（單元 1.1–5.2）。",
};

export default function S2IceFactoryPage() {
  return (
    <Container className="py-6 sm:py-10">
      <Breadcrumb
        items={[
          { href: "/", label: "首頁" },
          { href: "/s2", label: "中二地理" },
          { label: "極地漁廠大亨" },
        ]}
      />
      <IceFactoryGame grade="s2" />
    </Container>
  );
}
