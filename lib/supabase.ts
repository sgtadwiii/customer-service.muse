import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  if (!client) client = createClient(url, anonKey);
  return client;
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY),
  );
}

export type LeaderboardEntry = {
  id?: string;
  player_name: string;
  score: number;
  reputation: number;
  cash: number;
  day: number;
  created_at?: string;
};

export async function saveScore(entry: LeaderboardEntry): Promise<string> {
  const supabase = getSupabase();
  if (!supabase) return "Mode demo: skor tersimpan lokal di browser.";
  const { error } = await supabase.from("cs_leaderboard").insert(entry);
  if (error) return `Gagal simpan ke Supabase: ${error.message}`;
  return "Skor tersimpan ke Supabase.";
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const supabase = getSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("cs_leaderboard")
    .select("player_name, score, reputation, cash, day, created_at")
    .order("score", { ascending: false })
    .limit(10);
  if (error || !data) return [];
  return data as LeaderboardEntry[];
}
