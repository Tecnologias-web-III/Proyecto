import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";

export const supabase =
  supabaseUrl && supabaseAnonKey
    ? createClient(supabaseUrl, supabaseAnonKey, {
        global: {
          fetch: (input, init = {}) => {
            const headers = new Headers(init.headers);
            if (
              supabaseAnonKey.startsWith("sb_publishable_") &&
              headers.get("Authorization") === `Bearer ${supabaseAnonKey}`
            ) {
              headers.delete("Authorization");
            }
            return fetch(input, { ...init, headers });
          },
        },
      })
    : null;