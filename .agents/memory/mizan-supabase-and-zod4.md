---
name: Mizan Supabase project and Zod v4 forms
description: Mizan uses its own Supabase project from Replit Secrets (with public.profiles), separate from the MCP-connected store project, and uses zod4Resolver for Zod v4 forms.
---

- The Mizan web app connects to the Supabase project configured in `SUPABASE_URL` / `SUPABASE_Publishable_key` (Replit Secrets), which uses `public.profiles (id, username, salary, created_at)` — this is a different Supabase project than the store project visible in the Supabase MCP connector.
  **Why:** Running MCP migrations or inspecting tables in the MCP project does not affect the live Mizan app; querying `mizan_profiles` failed with `PGRST205` against Mizan's real project.
  **How to apply:** When modifying Mizan's Supabase schema or queries, target `public.profiles` (keyed by `id`) and verify against `SUPABASE_URL` or provide SQL for the user to run in Mizan's Supabase SQL Editor.

- Use `zod4Resolver` (`artifacts/mizan-web/src/lib/zod-resolver.ts`) instead of `@hookform/resolvers/zod`'s `zodResolver` in `mizan-web`.
  **Why:** `@hookform/resolvers` 3.10.0 expects Zod v3's `error.errors`, while the workspace runs `zod` 4.6.7 (`error.issues`), causing uncaught `ZodError` crashes on validation failure.
  **How to apply:** Import `zod4Resolver` for any `react-hook-form` form in `mizan-web`.
