/*
 * BOOK READER CONFIGURATION  -- the only file you normally need to edit.
 *
 * To add a language: put the PDF in the "books" folder (e.g. books/fr.pdf) and set
 * its "pdf" value below, e.g.  pdf: "books/fr.pdf".  Leave it as null to show the
 * button greyed out as "soon".
 */
window.READER_CONFIG = {
  title: "Suffering and The Thesis of Purgatory",
  subtitle: "With prophetic warnings for our world \u2014 as revealed by the Blessed Virgin Mary to Iveta Cleophas Fernandes",

  // "Buy the paperback" button. (The Kindle page B08XFP59C9 lists the paperback too.)
  buyUrl: "https://www.amazon.com.au/dp/0645107107",
  buyLabel: "Buy the paperback",

  // One entry per language button. "pdf" is a web address or a path relative to index.html.
  // "frontCover" / "backCover" (optional): images shown as the first and last page of the book.
  languages: [
    { code: "en", label: "English",  pdf: "books/en.pdf", frontCover: "books/en-front-cover.jpg", backCover: "books/en-back-cover.jpg" },
    { code: "fr", label: "Fran\u00e7ais", pdf: null },
    { code: "it", label: "Italiano", pdf: null },
    { code: "es", label: "Espa\u00f1ol",  pdf: null }
  ],
  defaultLanguage: "en",

  translation: {
    // Tried in this order. Available: "google-ext" (keyless, prototype only), "mymemory" (keyless, small free limit),
    // "proxy" (your own Cloudflare Worker / server -- see README). For the live site use ["proxy"].
    // Notice shown at the top of the translation panel (English, plus the same text in the chosen language).
    disclaimer: "Machine translation \u2014 this automatic translation may contain errors, and religious terms and expressions can be translated in different ways. Please refer to the original English text for the authoritative wording.",

    providers: ["google-ext", "mymemory"],
    proxyUrl: "",   // e.g. "https://translate.your-name.workers.dev"
    // Languages offered in the "Translate this page" menu, in this order.
    // "note" is optional small text after the name. "api" = language code sent to the translation service
    // (only if different from "code"). "script": "romi" = rewrite the Konkani (Devanagari) result in Romi Konkani.
    languages: [
      { code: "fr",  label: "French" },
      { code: "de",  label: "German" },
      { code: "es",  label: "Spanish" },
      { code: "it",  label: "Italian" },
      { code: "gom-romi", label: "Konkani (Roman script)", api: "gom", script: "romi" },
      { code: "hi",  label: "Hindi" },
      { code: "pl",  label: "Polish" },
      { code: "pt",  label: "Portuguese" },
      { code: "ml",  label: "Malayalam" },
      { code: "ta",  label: "Tamil" },
      { code: "tl",  label: "Filipino" }
    ]
  }
};
