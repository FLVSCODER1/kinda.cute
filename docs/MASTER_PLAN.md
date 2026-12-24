# kinda. · Allen High pilot

**Target**  January 7, 2027 · **State**  Prelaunch · **Scope**  Allen High School only

Production includes email/password account creation for `student.allenisd.org` addresses and private profile-draft routes. These routes do not establish age or campus eligibility. Keep the fictional Daily Seven demo and enrollment lab on protected previews only; do not enable student discovery or interaction until the release gates are met.
Check boxes only for completed, tested work. Keep product decisions here and update
the short handoff with each PR. Do not put student details or credentials in this public repository.

## December 19–21 · Foundation

- [x] Serve separate preview and public builds. Run the Node test suite before Vercel builds either one.
- [x] Exercise six fictional enrollment scenarios, recheck and graduation in a browser.
- [x] Define the server identity and data model. Isolate test data from production. Add a test provider, session expiry, revocation and permission tests. Document the smallest required configuration.
- [x] Compare [provider coverage and school account restrictions](PROVIDERS.md). Integrate separate synthetic sources for identity, age and current primary campus into the session checks.
- [ ] Confirm permitted use and test an authorized provider for ages 14–18, current campus, semester renewal, graduation and revocation. Require exact verified `student.allenisd.org` accounts and separate age/campus evidence. District email alone is insufficient.
- [x] Require an explicit session store and test revocation during an in-flight lookup, expiry and loss of eligibility across independent SQLite connections with synthetic data.
- [x] Exercise partial and total storage outages, timeouts, logout retry and restart in separate local Node processes with synthetic data. See [session recovery](SESSIONS.md).
- [x] Test emergency pause, restart, resume, in-flight denial and explicit expiry cleanup using synthetic records only.
- [x] Exercise subject-wide session erasure, delayed issuance and restartable permit cleanup with synthetic records. See [deletion procedure](SESSIONS.md#account-deletion-and-session-cleanup).
- [ ] Validate durable shared storage, deletion and recovery across actual server instances before using account/profile routes with real student data. Local SQLite is a test fixture only.
- [ ] Prove the chosen provider flow with test credentials. Keep verification documents out of app storage. Establish retention, deletion, appeal and incident procedures.

## December 22–24 · Onboarding

- [x] Add responsive Discover, Matches and Me navigation, light and dark themes, rounded type and cherry accents.
- [x] Save mode, theme and reduced motion only in this browser. Support blocked storage and clear the display key on Reset demo.
- [x] Keep Close visible when scrolling profiles and other dialogs. Check keyboard scrolling, Escape and return focus on short screens.
- [x] Demo the Me editor with in-tab photos, bio, custom and suggested interests. Preserve display labels and compare private hobby keys against fictional cards on the server only after opt-in.
- [x] Simulate card themes, one to five prompts, two intentions, optional religion with independent display controls, three private filters and seven compatibility questions. Show specific shared reasons only.
- [x] Simulate the two-photo minimum, solo cover guidance, cover recheck and secondary photo review in the tab. Sample badges describe enrollment, age and photo checks. No identity evidence or actual approval.
- [ ] Build profiles, private preferences, seven starter questions, 15 optional follow-ups and a skippable daily question.
- [x] Hide likely contact details in profile previews, warn at the field and reject flagged interests in both editor and API. Reuse the check for demo comments.
- [x] Skip identical processed photos, including renamed copies, and require distinct photos in simulated review.
- [ ] Add review states. Screen submissions and edits, including profile photos. Require human approval before initial visibility. Never expose contact information in profiles.
- [ ] Enforce independent age and enrollment checks on the server. Only current Allen High students aged 14–18 qualify. Exclude other campuses, including separate freshman centers. Recheck every 90 days, each semester and on flags. End access on graduation or turning 19, whichever comes first.

- [x] Link the temporary fictional profile gallery from the demo footer. Show the same three labeled, age-free photo profiles in the first demo pack, Grid and Swipe.

## December 25–27 · Discovery

- [ ] Test the eligibility policy on synthetic birthday boundaries, including leap years. Proposed gap is two calendar years plus 60 days for under-18 peers, reduced to one year plus 60 days when either is 18. Resolve adult/minor contact and existing-match birthday transitions in safety review before any live use. Keep unreviewed paths closed.
- [ ] Rank mutually eligible profiles by compatibility. Explain shared interests, keep scores and likes private, and prioritize eligible incoming likes. No public rejection counts or reputation scores.
- [x] Demo oldest-first packs at 4:30 PM Central, two slots, four base likes and at most one earned bonus per pack. Include 10-second undo, pass cooldowns, dismissal, element likes with local comments and priority for unseen cards after exhausting likes.
- [ ] Enforce these pack rules with an authoritative server clock and durable decisions. Schedule eligible incoming likes within two to three packs when feasible. Share one server-side allowance across pack, swipe and grid. Fewer eligible profiles means a smaller pack. Check concurrency and reset boundaries.
- [x] Demo the pack opening, individual reveals, swipe and grid modes, a shared four-like counter, sample matches and interest editing using fictional cards.
- [x] Demo a draggable tear, face-down deal, individual flips and Reveal all. Move Pack, Swipe and Grid selection to Settings with theme and reduced motion controls.
- [ ] Allow card customization. A pass can return after 30 days. Permanent dismissal and blocking must survive refreshes.

## December 28–30 · Conversations

- [ ] Support mutual matches, randomly chosen first speaker, optional shared-interest prompts and text chat. Check authorization on every read and send.
- [ ] Archive after 14 inactive days. Offer an independent, private check-in 14 days after matching. Going well pauses inbound and outbound discovery until manually resumed, with a monthly check-in. Didn't work out excludes the pair. Skipping changes nothing.
- [ ] Add per-category notification controls, global privacy, mute all and customizable quiet hours defaulting to 10 pm–7 am local. Avoid sensitive lock-screen content.

## December 31–January 2 · Safety and privacy

- [x] Clear the local profile independently of activity and stored display preferences.
- [x] Remove all photo copies, including review and cover state, and interrupt pending imports.
- [x] Clear fictional activity, pending undo, comments and pack state independently.
- [x] Keep hobbies local by default. Cancel outstanding related-interest requests on removal or opt-out.
- [x] Discard in-tab profile and activity on page exit and remove closed dialog drafts.
- [x] Reject browser origin mismatches and query inputs on the interest endpoint. Disable response caching.
- [x] Restrict scripts, framing, connections, referrers and unused browser permissions in the deployment configuration.
- [ ] Make blocking, unmatching and reporting accessible from profiles, matches and archived chats. Enforce mutual invisibility and revoke stale access immediately.
- [ ] Add severity-based text warnings and blocking, a restricted incident queue, human escalation and appeals. Audit moderator access. Never let ordinary members or peer testers browse private messages.
- [x] Limit signup attempts per normalized email with a distributed Firestore transaction and a keyed email identifier; reject attempts when the limit is reached.
- [ ] Test deployed deletion and rate limits, add protection against bulk attempts across many email addresses, and verify notification privacy, emergency disablement and moderation coverage. Confirm trained reviewer availability and response expectations.

## January 3–7 · Release decision

- [ ] Jan 3–4 · Exercise end-to-end fictional accounts on the protected staging branch. Cover sparse pools, transfers, provider failures, suspension, reporting, blocked users, time shifts and accessibility.
- [ ] Jan 5–6 · Rehearse rollback and incident handling. Document privacy, consent, safety, policy and applicable legal review, including relevant Texas online dating disclosures. Verify approval and operational ownership before real enrollment.
- [ ] Jan 7 · Report test evidence and a release decision. Keep real student interactions limited if readiness is unresolved. A working simulation alone does not establish launch readiness.


## Development and handoff

- Check main, open PRs, current deployments and this checklist. Prioritize unfinished work and avoid duplicate builds. Keep the next task actionable. No separate reporting-only session.
- Run `node --test` and `node scripts/build.mjs` on Node 24 or later. For a local simulation use `VERCEL_ENV=preview node scripts/build.mjs` then `python3 -m http.server 8080 --bind 127.0.0.1 -d dist`. The static server falls back to exact interest matches. Use Vercel dev or the protected preview for the hobby endpoint. To switch back, rebuild with `VERCEL_ENV=production`.
- Each PR gets a Vercel preview. Verify the latest commit, tests, intended diff and preview before merging. Confirm main stays healthy and advance the staging branch to tested main by fast-forward only. Never expose preview modules through public routes.
- **Latest** · Email/password signup, verified sign-in, and private profile-draft setup are available for `student.allenisd.org` accounts. Signup and sign-in attempts have distributed per-email Firestore limits. A shared signup ceiling also limits bursts across addresses. These limits do not verify age or campus. No authoritative age or campus provider is integrated. Run `node --test test/sessions.test.mjs` for subject erasure, access races, isolation and cleanup retries. No project drains listed on Dec 20. Team retention remains unverified.
- **Next** · Verify log and trace retention before accepting real student profile data. Approve durable shared storage, then exercise deletion and restoration on isolated workers. Verify Firestore quota behavior and rate-limit cleanup, and test the deployed throttle. Provider authorization, age/campus eligibility, privacy and moderation review remain open. Account creation alone is not launch approval.

## Settings and safety update

- [x] Move the student review controls into Settings → Verification. Include notification preferences, private requests, deletion requests and sign-out.
- [x] Add a restricted safety queue, review access records, pending evidence withdrawal, a deployment pause and a dry-run-first operator erasure tool. Tested locally with synthetic records.
- [ ] Validate the new controls against deployed storage, reviewer permissions and retention policies. Existing staff review passed in the user's testing before this change.
- See [Settings and safety handoff](SETTINGS_HANDOFF.md) for the remaining scope, operating limits and test instructions.

## Privacy and account security follow-up

- [x] Save appearance and inactivity preferences locally with blocked-storage fallback.
- [x] Add rate-limited password recovery, sign-out across devices, owner data export and recent-sign-in checks.
- [x] Add self-service closure, protected operator recovery and dry-run retention cleanup.
- [x] Add structured help topics, scoped staff replies, queue pagination and a restricted audit view.
- [x] Test rules, retention, stale decisions, pagination and post-deletion writes on a disposable local Firestore emulator with simulated Auth.
- [x] Add a privacy notice, offline feedback and a 24-hour owner pause on profile and verification changes.
- [x] Add case reservations, appeal conflict checks, recent history, audit filters and stalled deletion warnings.
- [x] Add a guarded retention schedule and rehearse recovery of an older synthetic Firestore snapshot with a newer deletion record.
- [x] Add individual app token revocation, versioned privacy acknowledgments and in-app administrative updates.
- [x] Add temporary requested restrictions with independent reinstatement, priority and workload filters, audit exports and warnings.
- [x] Add opt-in interrupted closure recovery and bounded ticket integrity checks.
- [x] Exercise production and preview rebuilds, rollback cache separation and initial asset size limits.
- [ ] Verify the production schedule in dry-run mode, assign an operator to review warnings and validate recovery across all data stores.
- [ ] Verify live reset delivery, session revocation, recovery, backup retention and operational ownership. See [remaining scope](SETTINGS_HANDOFF.md#what-is-still-missing).
