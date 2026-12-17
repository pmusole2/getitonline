"use client";
import { useParams } from "next/navigation";
import { DisputeAccess, type Case } from "@/components/disputes/shared";
import { DisputeCase } from "@/components/disputes/DisputeCase";

export default function Detail() {
  const id = useParams().id as Case["_id"];
  return (
    <DisputeAccess>
      {(user) => (
        <DisputeCase key={JSON.stringify([user._id, user.clerkId, user.role, id])} id={id} user={user} />
      )}
    </DisputeAccess>
  );
}
