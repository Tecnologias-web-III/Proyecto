import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || "";
const supabaseAnonJwt = import.meta.env.VITE_SUPABASE_ANON_JWT || "";
const usaClavePublicable = supabaseAnonKey.startsWith("sb_publishable_");

export const supabaseConfigurationError =
  !supabaseUrl || !supabaseAnonKey
    ? "Las credenciales de Supabase no estan configuradas en el archivo .env."
    : usaClavePublicable && !supabaseAnonJwt
      ? "Configura VITE_SUPABASE_ANON_JWT con el anon JWT de Supabase para usar la clave publishable."
      : "";

export const supabase =
  !supabaseConfigurationError
    ? createClient(
        supabaseUrl,
        supabaseAnonKey,
        usaClavePublicable
          ? {
              global: {
                headers: {
                  Authorization: `Bearer ${supabaseAnonJwt}`,
                },
              },
            }
          : undefined,
      )
    : null;