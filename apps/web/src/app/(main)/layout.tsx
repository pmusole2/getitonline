import { PinkieChat } from "@/components/ai/PinkieChat";
import { Footer } from "@/components/common/Footer";

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <PinkieChat>
      <main className="flex-1">{children}</main>
      <Footer />
    </PinkieChat>
  );
}
