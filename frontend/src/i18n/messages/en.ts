/**
 * English source catalog. Its keys and {placeholders} are the contract for every other language:
 * uz-latn.ts, uz-cyrl.ts and ru.ts must provide the same keys (the compiler checks), and each plural
 * message must list the categories its language uses (a test checks).
 */
export const en = {
  app: {
    home: "{app}, home",
    pageTitle: "{page} · {app}",
  },
  a11y: {
    skipToContent: "Skip to main content",
  },
  nav: {
    main: "Main",
    today: "Today",
    jobs: "Jobs",
    applications: "Applications",
    interviews: "Interviews",
    profile: "Profile",
  },
  assistant: {
    working: "Assistant is working",
    paused: "Assistant is paused",
    workingShort: "Working",
    pausedShort: "Paused",
    detail: {
      suggest: "only suggests jobs",
      prepare: "prepares, never sends",
      approve: "sends only after you approve",
      autopilot: "sends on its own, within your rules",
      test: "test mode: nothing is really sent",
      paused: "nothing is prepared or sent",
    },
    pause: "Pause",
    resume: "Resume",
    announcePaused: "Assistant paused. Nothing will be sent.",
    announceResumed: "Assistant is working again.",
    changeFailed: "Couldn’t change that. Try again.",
  },
  language: {
    label: "Language",
    current: "Language: {name}",
  },
  account: {
    menu: "Account: {name}",
    signedInAs: "Signed in as",
    fallbackName: "You",
    profile: "Profile",
    signOut: "Sign out",
  },
  states: {
    loading: "Loading…",
    errorTitle: "Something went wrong",
    errorBody: "I couldn’t load this. Check your connection and try again.",
    retry: "Try again",
    offlineTitle: "You’re offline",
    offlineBody: "This will load when you’re back online.",
    offlineBanner: "You’re offline. I’ll show what I have and catch up when you’re back.",
    backOnline: "Back online.",
    notFoundTitle: "This page doesn’t exist",
    notFoundBody: "The link may be old or mistyped.",
    goToday: "Go to Today",
    comingSoon: "This screen is being built.",
  },
  errors: {
    network: "No connection to the server. Check your internet and try again.",
    unauthorized: "Please sign in again.",
    forbidden: "You don’t have access to this.",
    csrf: "This was blocked for your safety. Reload the page and try again.",
    bad_origin: "This was blocked for your safety. Reload the page and try again.",
    rate_limited: "Too many attempts. Wait a minute and try again.",
    invalid_request: "Something in this form isn’t right. Check it and try again.",
    not_found: "This no longer exists.",
    internal: "The server had a problem. Try again in a moment.",
    unknown: "Something went wrong. Try again.",
  },
} as const;
