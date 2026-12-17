"use client";
import { useParams } from "next/navigation";
import { DisputeAccess, type Case } from "@/components/disputes/shared";
import { DisputeCase } from "@/components/disputes/DisputeCase";
import { isReviewerRole } from "@/lib/roles";

export default function StaffCase() {
  const id = useParams().id as Case["_id"];
  return (
    <DisputeAccess>
      {(user) =>
        isReviewerRole(user.role) ? <DisputeCase staff key={id} id={id} user={user} /> : <p>Staff only.</p>
      }
    </DisputeAccess>
  );
}
