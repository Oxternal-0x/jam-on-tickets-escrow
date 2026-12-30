import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { useStaffRole } from "@/hooks/useStaffRole";
import { AdminNav } from "@/components/admin/AdminNav";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [{ title: "Staff console — Jam-on-Tickets" }, { name: "robots", content: "noindex" }],
  }),
  component: AdminLayout,
});

function AdminLayout() {
  const { loading, isStaff, role } = useStaffRole();

  if (loading) {
    return <div className="container-page py-16 text-muted-foreground">Loading staff console…</div>;
  }

  if (!isStaff) {
    return (
      <div className="container-page py-16">
        <div className="mx-auto max-w-lg rounded-2xl border border-border bg-card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-destructive" aria-hidden="true" />
          <h1 className="mt-4 font-display text-3xl">Permission denied</h1>
          <p className="mt-2 text-muted-foreground">
            You need moderator or admin access to view this area.
          </p>
          <Button asChild className="mt-6" variant="outline">
            <Link to="/">Back to home</Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page py-8">
      <div className="mx-auto max-w-6xl">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-4xl">Staff console</h1>
            <p className="text-sm text-muted-foreground">
              Signed in as <span className="uppercase tracking-widest text-foreground">{role}</span>
            </p>
          </div>
        </div>
        <div className="mb-6">
          <AdminNav />
        </div>
        <Outlet />
      </div>
    </div>
  );
}
