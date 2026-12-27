# Voice briefing implementation plan (27 Dec)

1. **Store**: add `BriefingSummary`/`SavedMemory.briefings`, `briefings` table, briefing methods and hydration; store tests (save script/audio, summaries without bytes, script rewrite clears audio, cascade delete, reopen persistence).
2. **Briefing script module**: `lib/briefing.ts` prompt builder, allowed tags, target-script and ≤500-char validation, tag stripping; unit tests.
3. **Speech module**: `lib/speech.ts` early-access primary via env (90 s, MP3 16 kHz), public Bulbul v3 fallback without tags (30 s), injectable fetch/env; unit tests; live fallback check.
4. **105B script call**: `lib/briefing-server.ts` with retries, strict JSON schema, validation; no live call in tests.
5. **API**: `app/api/memories/[id]/briefing/route.ts` GET audio + POST prepare, `maxDuration = 300`; partial-voice handling; store integration.
6. **Client**: `lib/briefing-client.ts`, `components/BeforeCall.tsx`, integration in `SavedMemories.tsx`, styles in `globals.css`.
7. **Config**: add private model/voice env to `.env.local` and Vercel (Production/Preview) without printing; `.env.example` names only; update README.
8. **Verify & ship**: `npm test`, typecheck, build; live API flow, fallback, language cache, delete cascade, leak grep; commit; deploy; verify on `callmaa.karmakarabhi.in`; clean temp data.
