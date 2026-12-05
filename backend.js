import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
const url = 'YOUR_SUPABASE_URL';
const key = 'YOUR_SUPABASE_PUBLISHABLE_KEY';
export const db = url.startsWith('https://') && !key.startsWith('YOUR_') ? createClient(url,key) : null;
