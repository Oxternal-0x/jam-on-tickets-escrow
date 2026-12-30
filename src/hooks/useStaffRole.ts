import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export type StaffRole = "admin" | "moderator" | "support" | "user" | null;

export function useStaffRole() {
  const q = useQuery({
    queryKey: ["me", "staff-role"],
    queryFn: async (): Promise<{ role: StaffRole; roles: string[]; userId: string | null }> => {
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id ?? null;
      if (!uid) return { role: null, roles: [], userId: null };
      const { data } = await supabase.from("user_roles").select("role").eq("user_id", uid);
      const roles = (data ?? []).map((r) => String(r.role));
      const priority: StaffRole[] = ["admin", "moderator", "support", "user"];
      const role = priority.find((r) => r && roles.includes(r)) ?? null;
      return { role, roles, userId: uid };
    },
    staleTime: 60_000,
  });
  const role = q.data?.role ?? null;
  const isStaff = role === "admin" || role === "moderator" || role === "support";
  const isModerator = role === "admin" || role === "moderator";
  const isAdmin = role === "admin";
  return {
    loading: q.isLoading,
    role,
    isStaff,
    isModerator,
    isAdmin,
    userId: q.data?.userId ?? null,
  };
}
