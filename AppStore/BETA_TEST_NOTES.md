# What to test

Use your own verified Trainkit email account; it is shared with trainkit.dev. No Vercel account is needed.

Open Your data and read the Apple Health upload consent before connecting. Choose which Health types you allow. Confirm that known workouts and source-separated recovery readings appear on the website after sync. Test moving training/recovery days, viewing a full workout, logging effort and checking progress.

Test offline catch-up, app restart, sign-out and account switching, stopping uploads and cloud Health deletion. Report delays with app version/iOS version and general timing; do not post health samples, credentials or private exports in public issues.

Background updates depend on iOS and must be tested on a physical iPhone. Simulator background delivery is not a release proof.

Build 5 also includes a mobile UX redesign. Test the four main tabs; Profile & settings → Connections & data; the day selector and full session labels; recording a full or partial planned workout; keeping or discarding an unfinished entry; Progress sport filtering; Plan → Fit my week sections; training tools and hours/minutes preferences.

Health history and measurement fixes are combined in this build. For an existing Health connection, review the new explicit workout-measurement access option before enabling it. Keep the app open during initial history catch-up and verify that recorded measurements appear once the import settles.

Build 6 fixes issues found in a screen-by-screen audit: secondary text contrast and small labels, enlarged-text header layout, first-workout week after enrollment, week continuity between Calendar and Fit my week, and visible dates in Adjust week. Test keeping/discarding edits through settings shortcuts and continuation Cancel/source-week buttons. Toolkit detail screens now have page headings, and successful fueling entries clear their freeform inputs. Today refreshes its local date after foreground/midnight. This does not expand Health/Calendar access or change encryption. Full audit evidence and hardware limits are in `docs/VERIFICATION.md`.


Build 7: verify that heart-rate ranges, power, energy, elevation/descent, steps,
step rate, speed and recorded running-form metrics appear in Progress after
Your data → Apple Health → Update Health access & measurements. Existing runs
should be enriched without losing notes or being duplicated. Limited permissions
must leave measurements missing. Step rate from totals and device calorie
estimates are labeled. Test the recording-source selector, source-separated
comparable runs, and the Methods, evidence & measurement limits references.
This is descriptive monitoring, with no readiness score, injury prediction,
threshold estimate or universal technique target. Physical sensor accuracy,
real-device permissions and background delivery still require hardware testing.
