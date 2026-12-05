# What to test

Use your own verified Trainkit email account; it is shared with trainkit.dev. No Vercel account is needed.

Open Your data and read the Apple Health upload consent before connecting. Choose which Health types you allow. Confirm that known workouts and source-separated recovery readings appear on the website after sync. Test moving training/recovery days, viewing a full workout, logging effort and checking progress.

Test offline catch-up, app restart, sign-out and account switching, stopping uploads and cloud Health deletion. Report delays with app version/iOS version and general timing; do not post health samples, credentials or private exports in public issues.

Background updates depend on iOS and must be tested on a physical iPhone. Simulator background delivery is not a release proof.

Build 5 also includes a mobile UX redesign. Test the four main tabs; Profile & settings → Connections & data; the day selector and full session labels; recording a full or partial planned workout; keeping or discarding an unfinished entry; Progress sport filtering; Plan → Fit my week sections; training tools and hours/minutes preferences.

Health history and measurement fixes are combined in this build. For an existing Health connection, review the new explicit workout-measurement access option before enabling it. Keep the app open during initial history catch-up and verify that recorded measurements appear once the import settles.
