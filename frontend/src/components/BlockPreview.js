import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

/*
 * Hover card for the Builder's block list: a small looping animation of what
 * the block looks like in an email and what it does, plus one line of text.
 * Everything is drawn with divs (no images), in the brand colour.
 */

const BRAND = "#7380b6";
const loop = (duration, extra = {}) => ({ duration, repeat: Infinity, ease: "easeInOut", ...extra });

const INFO = {
  title: ["Heading", "A big line that tells readers what a section is about."],
  text: ["Text", "Paragraphs with bold, links and lists. Add the reader's name with personalize."],
  quote: ["Quote", "Put a review or a striking sentence in the spotlight."],
  image: ["Image", "A photo or banner across the email. Can link to a page."],
  imagetext: ["Image + text", "Picture and story side by side. On phones they stack."],
  video: ["Video", "Paste a YouTube link: the email shows its thumbnail and a play button."],
  button: ["Button", "One clear action. Readers tap it to open your link."],
  social: ["Social links", "Round buttons to your social profiles."],
  logo: ["Logo", "Your brand at the top, linked to your website."],
  divider: ["Divider", "A thin line to separate parts of the email."],
  spacer: ["Space", "Breathing room between blocks. You set the height."],
  html: ["HTML", "Paste your own email code for something special."],
  columns: ["Columns", "Build your own grid: 1 to 6 columns, drag the dividers to set the widths. Drop any block in a column; on phones they stack."],
};

// Grey placeholder line, like text in a wireframe.
function Line({ w = "100%", h = 6, delay = 0, animate = true, color = "#E2E8F0", className = "" }) {
  return (
    <motion.div className={`rounded-full ${className}`} style={{ height: h, background: color, transformOrigin: "left" }}
      initial={animate ? { scaleX: 0, width: w } : { width: w }}
      animate={animate ? { scaleX: [0, 1, 1, 0] } : { scaleX: 1 }}
      transition={animate ? loop(3.2, { times: [0, 0.25, 0.85, 1], delay }) : undefined} />
  );
}

function Scene({ type, still }) {
  const a = !still;
  switch (type) {
    case "title":
      return (
        <div className="space-y-2.5">
          <div className="flex items-center gap-[2px] text-[17px] font-bold text-slate-900 leading-none h-5 overflow-hidden">
            {"Big news".split("").map((c, i) => (
              <motion.span key={i} initial={{ opacity: a ? 0 : 1 }} animate={a ? { opacity: [0, 1, 1, 0] } : {}}
                transition={a ? loop(3.2, { times: [0, 0.1, 0.85, 1], delay: i * 0.08 }) : undefined}>{c === " " ? " " : c}</motion.span>
            ))}
            {a && <motion.span className="w-[2px] h-4 bg-[#7380b6]" animate={{ opacity: [1, 0] }} transition={loop(0.6)} />}
          </div>
          <Line w="92%" animate={false} />
          <Line w="70%" animate={false} />
        </div>
      );
    case "text":
      return (
        <div className="space-y-2">
          <div className="text-[11px] text-slate-700">Hi <motion.span className="rounded px-1 font-medium" style={{ background: "#7380b622", color: BRAND }}
            animate={a ? { opacity: [0.4, 1, 1, 0.4] } : {}} transition={a ? loop(3.2) : undefined}>Ann</motion.span>,</div>
          {["100%", "94%", "98%", "60%"].map((w, i) => <Line key={i} w={w} delay={i * 0.18} animate={a} />)}
          <div className="flex gap-1.5 pt-1">
            {["B", "I", "•", "↗"].map((t, i) => (
              <motion.span key={t} className="w-5 h-5 rounded-md bg-slate-100 text-[10px] font-semibold text-slate-600 flex items-center justify-center"
                animate={a ? { backgroundColor: ["#F1F5F9", "#7380b633", "#F1F5F9"] } : {}} transition={a ? loop(3.2, { delay: 0.8 + i * 0.35 }) : undefined}>{t}</motion.span>
            ))}
          </div>
        </div>
      );
    case "quote":
      return (
        <div className="flex gap-3 items-stretch py-1">
          <motion.div className="w-1 rounded-full" style={{ background: BRAND, transformOrigin: "top" }}
            initial={{ scaleY: a ? 0 : 1 }} animate={a ? { scaleY: [0, 1, 1, 0] } : {}} transition={a ? loop(3.2, { times: [0, 0.2, 0.85, 1] }) : undefined} />
          <div className="flex-1 space-y-2">
            <div className="text-[13px] italic text-slate-800 leading-snug">"Best newsletter we read all month."</div>
            <motion.div className="text-[10px] font-semibold text-slate-500" animate={a ? { opacity: [0, 0, 1, 1, 0] } : {}}
              transition={a ? loop(3.2, { times: [0, 0.3, 0.45, 0.85, 1] }) : undefined}>— A happy reader</motion.div>
          </div>
        </div>
      );
    case "image":
      return (
        <div className="relative h-[92px] rounded-lg overflow-hidden" style={{ background: "#E0E4F2" }}>
          <motion.div className="absolute inset-0" style={{ background: "linear-gradient(135deg,#c9cfe8,#7380b6)" }}
            animate={a ? { opacity: [0, 1, 1, 0] } : { opacity: 1 }} transition={a ? loop(3.2, { times: [0, 0.3, 0.85, 1] }) : undefined} />
          <div className="absolute left-4 bottom-3 w-10 h-10 rounded-full bg-white/50" />
          <div className="absolute right-6 bottom-0 w-24 h-14 bg-white/30" style={{ clipPath: "polygon(0 100%,50% 0,100% 100%)" }} />
          {a && (
            <motion.div className="absolute w-3 h-3 border-2 border-white rounded-full" style={{ left: "60%", top: "40%" }}
              animate={{ scale: [0, 1.6, 0], opacity: [0, 1, 0] }} transition={loop(3.2, { times: [0, 0.75, 0.9], delay: 0 })} />
          )}
        </div>
      );
    case "imagetext":
      return (
        <motion.div className="flex gap-3" animate={a ? { flexDirection: ["row", "row", "column", "column", "row"] } : {}}
          transition={a ? loop(5, { times: [0, 0.4, 0.45, 0.9, 0.95], ease: "linear" }) : undefined}>
          <motion.div layout className="rounded-md shrink-0" style={{ background: "linear-gradient(135deg,#c9cfe8,#7380b6)", width: 86, height: 58 }} />
          <motion.div layout className="flex-1 space-y-1.5 min-w-[90px]">
            <div className="h-2 w-3/4 rounded-full bg-slate-800" />
            <Line w="100%" animate={false} />
            <Line w="80%" animate={false} />
            <div className="h-4 w-12 rounded" style={{ background: BRAND }} />
          </motion.div>
        </motion.div>
      );
    case "video":
      return (
        <div className="relative h-[92px] rounded-lg overflow-hidden" style={{ background: "linear-gradient(135deg,#1e293b,#475569)" }}>
          <motion.div className="absolute inset-0 m-auto w-10 h-10 rounded-full flex items-center justify-center text-white text-sm"
            style={{ background: BRAND }} animate={a ? { scale: [1, 1.12, 1] } : {}} transition={a ? loop(1.4) : undefined}>&#9654;</motion.div>
          {a && <motion.div className="absolute inset-0 m-auto w-10 h-10 rounded-full border-2" style={{ borderColor: BRAND }}
            animate={{ scale: [1, 1.9], opacity: [0.8, 0] }} transition={loop(1.4, { ease: "easeOut" })} />}
          <div className="absolute left-0 right-0 bottom-0 h-1 bg-white/20">
            <motion.div className="h-full" style={{ background: BRAND, transformOrigin: "left" }} animate={a ? { scaleX: [0, 1] } : { scaleX: 0.4 }}
              transition={a ? loop(4, { ease: "linear" }) : undefined} />
          </div>
        </div>
      );
    case "button":
      return (
        <div className="relative flex flex-col items-center gap-3 py-2">
          <Line w="80%" animate={false} />
          <motion.div className="px-5 h-8 rounded-lg text-white text-[12px] font-semibold flex items-center" style={{ background: BRAND }}
            animate={a ? { scale: [1, 1, 0.92, 1, 1] } : {}} transition={a ? loop(2.6, { times: [0, 0.55, 0.62, 0.7, 1] }) : undefined}>Read more</motion.div>
          {a && (
            <motion.div className="absolute w-4 h-5" style={{ left: "60%", top: 20 }}
              animate={{ x: [40, 0, 0, 0, 40], y: [30, 6, 8, 6, 30], opacity: [0, 1, 1, 1, 0] }}
              transition={loop(2.6, { times: [0, 0.45, 0.62, 0.75, 1] })}>
              <svg viewBox="0 0 16 20" width="16" height="20"><path d="M2 1 L2 16 L6 12 L9 19 L11 18 L8 11 L13 11 Z" fill="#0f172a" stroke="#fff" strokeWidth="1" /></svg>
            </motion.div>
          )}
        </div>
      );
    case "social":
      return (
        <div className="flex justify-center gap-2.5 py-5">
          {[0, 1, 2, 3].map((i) => (
            <motion.div key={i} className="w-8 h-8 rounded-full" style={{ background: BRAND }}
              initial={{ scale: a ? 0 : 1 }} animate={a ? { scale: [0, 1.15, 1, 1, 0] } : {}}
              transition={a ? loop(3.2, { times: [0, 0.15, 0.25, 0.85, 1], delay: i * 0.12 }) : undefined} />
          ))}
        </div>
      );
    case "logo":
      return (
        <div className="flex flex-col items-center gap-3 py-1">
          <motion.div className="h-8 px-4 rounded-md text-white text-[12px] font-bold tracking-widest flex items-center" style={{ background: BRAND }}
            animate={a ? { y: [-12, 0, 0, -12], opacity: [0, 1, 1, 0] } : {}} transition={a ? loop(3.2, { times: [0, 0.2, 0.85, 1] }) : undefined}>BRAND</motion.div>
          <div className="w-full space-y-1.5"><Line w="70%" animate={false} className="mx-auto" /><Line w="90%" animate={false} className="mx-auto" /></div>
        </div>
      );
    case "divider":
      return (
        <div className="space-y-3 py-1">
          <Line w="85%" animate={false} /><Line w="60%" animate={false} />
          <motion.div className="h-px bg-slate-300" style={{ transformOrigin: "left" }} initial={{ scaleX: a ? 0 : 1 }}
            animate={a ? { scaleX: [0, 1, 1, 0] } : {}} transition={a ? loop(2.8, { times: [0, 0.3, 0.85, 1] }) : undefined} />
          <Line w="90%" animate={false} /><Line w="50%" animate={false} />
        </div>
      );
    case "spacer":
      return (
        <div className="py-1">
          <Line w="85%" animate={false} />
          <motion.div className="my-1 rounded border border-dashed flex items-center justify-center text-[9px] font-medium overflow-hidden"
            style={{ borderColor: BRAND, color: BRAND }} animate={a ? { height: [8, 44, 44, 8] } : { height: 32 }}
            transition={a ? loop(3, { times: [0, 0.35, 0.8, 1] }) : undefined}>space</motion.div>
          <Line w="70%" animate={false} />
        </div>
      );
    case "columns":
      return (
        <motion.div className="grid gap-2" animate={a ? { gridTemplateColumns: ["1fr 1fr 0fr", "1fr 1fr 0fr", "1fr 1fr 1fr", "1fr 1fr 1fr", "1fr 1fr 0fr"] } : {}}
          style={{ gridTemplateColumns: "1fr 1fr 0fr" }} transition={a ? loop(6, { times: [0, 0.4, 0.5, 0.9, 1], ease: "easeInOut" }) : undefined}>
          {[0, 1, 2].map((i) => (
            <motion.div key={i} className="rounded-md border border-dashed p-1.5 space-y-1 min-h-[70px] min-w-0 overflow-hidden" style={{ borderColor: "#7380b680" }}
              animate={a && i === 2 ? { opacity: [0, 0, 1, 1, 0] } : {}} transition={a && i === 2 ? loop(6, { times: [0, 0.45, 0.55, 0.9, 1] }) : undefined}>
              <motion.div className="h-8 rounded" style={{ background: "linear-gradient(135deg,#c9cfe8,#7380b6)" }}
                initial={{ y: a && i === 0 ? -30 : 0, opacity: a && i === 0 ? 0 : 1 }}
                animate={a && i === 0 ? { y: [-30, 0, 0, 0, -30], opacity: [0, 1, 1, 1, 0] } : {}} transition={a && i === 0 ? loop(6, { times: [0, 0.12, 0.5, 0.9, 1] }) : undefined} />
              <div className="h-1.5 w-4/5 rounded-full bg-slate-200" />
              <div className="h-1.5 w-3/5 rounded-full bg-slate-200" />
            </motion.div>
          ))}
        </motion.div>
      );
    case "html":
      return (
        <div className="rounded-lg bg-[#0B0D12] p-3 font-mono text-[10px] leading-relaxed text-slate-300 h-[92px] overflow-hidden">
          {["<table>", "  <tr><td>", "    Your own code", "  </td></tr>", "</table>"].map((l, i) => (
            <motion.div key={i} className="whitespace-pre" style={{ color: i === 2 ? "#c9cfe8" : undefined }}
              initial={{ opacity: a ? 0 : 1 }} animate={a ? { opacity: [0, 1, 1, 0] } : {}}
              transition={a ? loop(3.4, { times: [0, 0.08, 0.85, 1], delay: i * 0.3 }) : undefined}>{l}</motion.div>
          ))}
        </div>
      );
    default:
      return null;
  }
}

/** Fixed card next to the hovered tile. `anchor` is the tile's DOMRect. */
export default function BlockPreview({ type, anchor }) {
  const still = useReducedMotion();
  const info = type && INFO[type];
  let style = {};
  if (anchor) {
    const width = 280;
    const right = anchor.right + 12 + width < window.innerWidth;
    style = {
      top: Math.max(12, Math.min(anchor.top - 12, window.innerHeight - 260)),
      left: right ? anchor.right + 12 : Math.max(12, anchor.left - width - 12),
      width,
    };
  }
  return createPortal(
    <AnimatePresence>
      {info && anchor && (
        <motion.div key={type} role="tooltip" data-testid={`block-preview-${type}`}
          initial={{ opacity: 0, x: -6, scale: 0.97 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -6, scale: 0.97 }}
          transition={{ duration: 0.16 }}
          className="fixed z-[120] pointer-events-none bg-white rounded-[22px] shadow-[0_24px_60px_rgba(15,23,42,0.22)] border border-slate-200 p-3"
          style={style}>
          <div className="light-scope rounded-2xl bg-[#F1F5F9] p-3">
            <div className="rounded-xl bg-[#ffffff] p-4 shadow-sm min-h-[124px] flex flex-col justify-center">
              <Scene type={type} still={still} />
            </div>
          </div>
          <div className="px-1.5 pt-3 pb-1">
            <div className="text-[13px] font-semibold text-slate-900">{info[0]}</div>
            <p className="text-xs text-slate-500 mt-0.5 leading-snug">{info[1]}</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
