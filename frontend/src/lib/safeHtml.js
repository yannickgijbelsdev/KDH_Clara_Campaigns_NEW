import DOMPurify from "dompurify";

/*
 * Campaign HTML is written by users. Before it is put into the app's own page
 * (not a sandboxed iframe) it goes through DOMPurify, so scripts, event
 * handlers and javascript: links are removed. Email styling stays.
 */
export function safeHtml(html) {
  return DOMPurify.sanitize(String(html || ""), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["script", "iframe", "object", "embed", "form", "base", "meta", "link"],
    FORBID_ATTR: ["srcdoc"],
  });
}
