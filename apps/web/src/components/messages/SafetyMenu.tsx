import { useState } from "react";
import { Ellipsis } from "lucide-react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Participants } from "./Thread";

const reasons = {
  harassment_or_abuse: "Harassment or abuse",
  spam_or_scam: "Spam or scam",
  unsafe_content: "Unsafe content",
  other: "Other",
};

export function SafetyMenu({
  userId,
  conversationId,
  blocked,
}: Participants & { blocked: boolean }) {
  const block = useMutation(api.conversations.blockConversation);
  const report = useMutation(api.conversations.reportConversation);
  const [action, setAction] = useState<"Block" | "Report" | null>(null);
  const [reason, setReason] = useState<keyof typeof reasons>("other");
  const [pending, setPending] = useState(false);
  async function confirm() {
    if (!action || pending) return;
    setPending(true);
    try {
      if (action === "Block") await block({ conversationId, userId });
      else await report({ conversationId, reporterId: userId, reason });
      toast.success(
        action === "Block" ? "Conversation blocked" : "Report sent",
      );
      setAction(null);
    } catch {
      toast.error(`${action} failed. Try again.`);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label="Conversation safety" variant="ghost" size="icon">
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setReason("other");
              setAction("Report");
            }}
          >
            Report
          </DropdownMenuItem>
          {!blocked && (
            <DropdownMenuItem onSelect={() => setAction("Block")}>
              Block
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={!!action}
        onOpenChange={(open) => {
          if (!open && !pending) setAction(null);
        }}
      >
        <DialogContent>
          <DialogTitle>{action} conversation</DialogTitle>
          <DialogDescription>
            {action === "Block"
              ? "This stops buyer/seller messaging for this conversation."
              : "Send this conversation to moderation for review?"}
          </DialogDescription>
          {action === "Report" && (
            <label>
              Reason
              <select
                className="mt-2 w-full rounded-md border bg-background p-2"
                value={reason}
                onChange={(event) =>
                  setReason(event.target.value as keyof typeof reasons)
                }
              >
                {Object.entries(reasons).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={pending}
              onClick={() => setAction(null)}
            >
              Cancel
            </Button>
            <Button
              disabled={pending}
              variant={action === "Block" ? "destructive" : "default"}
              onClick={confirm}
            >
              {action}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
