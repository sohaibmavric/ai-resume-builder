# Quickstart & Validation: AI Resume Builder (001)

## Prerequisites
- Node.js 24, npm 11, Docker (for PostgreSQL and integration tests)
- An OpenAI API key (only for real AI runs; tests use fakes)

## Setup
```bash
docker compose up -d postgres            # PostgreSQL 16 on localhost:5434

cd backend
cp env.example .env                      # then set JWT_ACCESS_SECRET (and OPENAI_API_KEY for real AI)
npm install
npx playwright install chromium          # PDF renderer
npm run migration:run
npm run start:dev                        # http://localhost:4000/api/v1, Swagger at /api/docs

cd ../web
cp .env.example .env.local               # NEXT_PUBLIC_API_URL=http://localhost:4000/api/v1
npm install
npm run dev                              # http://localhost:3000
```

## Tests
```bash
cd backend
npm run lint && npm run typecheck
npm test                                 # unit (agents mocked)
npm run test:int                         # integration (testcontainers Postgres)
npm run test:ats                         # PDF round-trip for every template × theme × font
npm run migration:verify                 # up → down → up on a fresh DB

cd ../web
npm run lint && npm run typecheck && npm test
npm run test:e2e                         # Playwright, against local backend with AI_FAKE=true
```

`AI_FAKE=true` makes the backend use `FakeAgentRunner` fixtures so the whole flow works offline.

## Manual validation (maps to user stories)

1. **US6 Auth** — Register `demo@example.com` / a 12-char password → signed in. Reload: still signed in
   (silent refresh). Change password in a second browser → first browser is signed out on next refresh.
2. **US1 Profile** — Upload `backend/test/fixtures/resumes/sample-swe.pdf` → review screen shows
   experience/education/skills, low-confidence fields highlighted → Confirm. Upload `sample-swe.docx` →
   merge plan shows duplicates, no duplicate entries after confirm. Upload a scanned PDF → "no text" error.
3. **US2 Tailor** — Paste `backend/test/fixtures/jds/backend-engineer.txt` → keyword list + initial score.
   Generate (1 page, Classic/Navy/Inter) → before/after score, ATS report, gaps include skills not in
   profile and **those skills are absent from the resume**. Download PDF → filename
   `Firstname_Lastname_Company_Role.pdf`; select-all text in a PDF viewer copies the whole resume in order;
   `pdftotext` output contains every heading and bullet.
4. **US3 Edit** — Reject one bullet (original returns), edit one, lock the Skills section, regenerate
   Experience → locked/edited items unchanged; score recalculated.
5. **US4 Design** — Cycle templates/themes/fonts; preview updates < 2 s; Creative shows ATS warning.
6. **US5 Versions** — Duplicate, rename, set status "applied", compare two revisions, re-download old one.
7. **Data ownership** — Export JSON contains profile, JDs, resumes. Delete account → login fails.
