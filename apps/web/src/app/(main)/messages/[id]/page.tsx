import { Inbox } from "@/components/messages/Inbox";

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return <Inbox id={(await params).id} />;
}
