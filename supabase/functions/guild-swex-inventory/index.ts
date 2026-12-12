import { createClient } from "npm:@supabase/supabase-js@2.119.1";
import { createInventoryHandler } from "./inventory.js";

const url = Deno.env.get("SUPABASE_URL");
const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
if (!url || !secret) throw new Error("Supabase credentials are unavailable.");

const client = createClient(url, secret, {
  auth: { persistSession: false, autoRefreshToken: false },
});
Deno.serve(createInventoryHandler(client));
