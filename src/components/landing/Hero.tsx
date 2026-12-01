"use client";
import { ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";

/** Optional looping background clip (a warm wedding film). Leave empty to use the built-in brass-and-basil backdrop. */
const BACKGROUND_VIDEO_SRC = "";

const BAR_HEIGHTS = [
  23, 40, 53, 40, 33, 14, 7, 17, 75, 65,
  88, 75, 65, 47, 33, 88, 4, 7, 9, 14,
  95, 65, 79, 37, 7, 40, 17, 20, 62, 47,
  92, 72,
];

const BRASS = "#D9BE7A";

type Direction = "up" | "down" | "scale";
const DIRECTION_CLASS: Record<Direction, string> = { up: "animate-fade-up", down: "animate-fade-down", scale: "animate-fade-scale" };

function Animate({ children, delay = 0, className = "", direction = "up" }: { children: ReactNode; delay?: number; className?: string; direction?: Direction }) {
  return (
    <div className={`opacity-0 ${DIRECTION_CLASS[direction]} ${className}`} style={{ animationDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** Sample RSVP card. Clearly labelled as sample data; the last four bars are projected replies. */
function RsvpCard() {
  const maxHeight = Math.max(...BAR_HEIGHTS);
  return (
    <Animate delay={900} direction="scale" className="w-full max-w-[405px] mx-auto lg:mx-0">
      <div className="w-full rounded-[24px] sm:rounded-[33px] bg-[rgba(17,16,15,0.35)] backdrop-blur-[20px] p-5 sm:p-8 pb-5 sm:pb-6">
        <p className="text-white text-[16px] sm:text-[20px] font-[450] leading-[20px] mb-3 sm:mb-4">Confirmed Guests</p>
        <p className="mb-2 sm:mb-3">
          <span className="text-white text-[28px] sm:text-[46px] font-[450] leading-[1]">142</span>
          <span className="text-white/20 text-[28px] sm:text-[46px] font-[450] leading-[1]">/160</span>
        </p>
        <div className="flex items-center gap-[10px] mb-6 sm:mb-8">
          <span className="px-[6px] py-[7px] bg-white/20 rounded-[6px] text-white text-[12px] sm:text-[14px] font-[450] leading-[14px]">89% replied</span>
          <span className="text-white/80 text-[12px] sm:text-[14px] font-[450] leading-[14px] opacity-70">Sharma–Iyer wedding · sample data</span>
        </div>
        <div className="relative">
          <div className="flex items-end gap-[1.5px] h-[80px] sm:h-[100px]">
            {BAR_HEIGHTS.map((h, i) => {
              const isProjected = i >= 28;
              return (
                <div
                  key={i}
                  className="flex-1 rounded-[0.5px] animate-bar-grow origin-bottom"
                  style={{ height: `${(h / maxHeight) * 100}%`, backgroundColor: isProjected ? "rgba(255,255,255,0.1)" : "white", animationDelay: `${1100 + i * 30}ms` }}
                />
              );
            })}
          </div>
          <div className="absolute inset-0 pointer-events-none">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="absolute top-0 bottom-0 w-px bg-white/10" style={{ left: `${((i + 1) / 5) * 100}%` }} />
            ))}
          </div>
          <div className="flex justify-between mt-3">
            {["Day 1", "Day 3", "Day 5", "Day 7", "Day 9"].map((t, i) => (
              <span key={i} className="text-[9px] sm:text-[10px] font-[450] leading-[10px] text-white/80" style={{ opacity: i >= 3 ? 0.4 : 1 }}>{t}</span>
            ))}
          </div>
        </div>
        <p className="mt-4 text-[10px] leading-[14px] text-white/40">Replies per day. Last four bars are projected.</p>
      </div>
    </Animate>
  );
}

const LINKS = [
  { label: "Dashboard", href: "/command-centre" },
  { label: "Events", href: "/events" },
  { label: "Guests", href: "/guest-intelligence" },
  { label: "Insights", href: "/insights" },
];

export default function Hero() {
  return (
    <section className="relative w-full min-h-[100svh] lg:h-screen overflow-hidden bg-[#0A0E0B]" style={{ fontFamily: "'Suisse Intl', 'Inter Variable', -apple-system, BlinkMacSystemFont, sans-serif" }}>
      {/* eslint-disable-next-line @next/next/no-page-custom-font */}
      <link href="https://db.onlinewebfonts.com/c/13ab13418f633c1b0516fed6e30bedbc?family=Suisse+Int%27l" rel="stylesheet" />

      {BACKGROUND_VIDEO_SRC ? (
        <video className="absolute inset-0 w-full h-full object-cover" src={BACKGROUND_VIDEO_SRC} autoPlay loop muted playsInline />
      ) : (
        <div className="absolute inset-0" aria-hidden>
          <div className="absolute inset-0 bg-[radial-gradient(60%_60%_at_82%_18%,rgba(201,162,75,0.30),transparent_70%)]" />
          <div className="absolute inset-0 bg-[radial-gradient(55%_55%_at_8%_92%,rgba(52,110,78,0.38),transparent_70%)]" />
          <div className="animate-drift absolute -top-24 right-[12%] size-[340px] rounded-full bg-[rgba(217,190,122,0.16)] blur-[90px]" />
          <div className="animate-drift absolute bottom-[-80px] left-[18%] size-[420px] rounded-full bg-[rgba(52,110,78,0.22)] blur-[110px]" style={{ animationDuration: "24s" }} />
          <svg className="absolute -right-24 top-1/2 hidden h-[760px] -translate-y-1/2 opacity-[0.16] lg:block" viewBox="0 0 400 760" fill="none" stroke={BRASS} strokeWidth="1.2" strokeLinecap="round">
            <path d="M200 740C196 560 212 380 200 20" />
            {Array.from({ length: 11 }).map((_, i) => {
              const y = 90 + i * 58;
              const s = 1 - i * 0.045;
              return (
                <g key={i}>
                  <path d={`M200 ${y}C${200 - 40 * s} ${y - 34 * s} ${200 - 96 * s} ${y - 30 * s} ${200 - 130 * s} ${y - 70 * s}C${200 - 96 * s} ${y - 8 * s} ${200 - 60 * s} ${y + 6 * s} 200 ${y}Z`} />
                  <path d={`M200 ${y + 22}C${200 + 40 * s} ${y - 12 * s} ${200 + 96 * s} ${y - 8 * s} ${200 + 130 * s} ${y - 48 * s}C${200 + 96 * s} ${y + 14 * s} ${200 + 60 * s} ${y + 28 * s} 200 ${y + 22}Z`} />
                </g>
              );
            })}
          </svg>
        </div>
      )}

      <div className="relative z-10 h-full flex flex-col">
        <Nav />
        <div className="flex-1 flex items-center py-8">
          <div className="w-full max-w-[1800px] mx-auto px-5 sm:px-8 md:px-[82px] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-10 lg:gap-12">
            <div className="max-w-[593px]">
              <Animate delay={200} direction="up">
                <p className="mb-5 text-[11px] sm:text-[12px] font-[450] uppercase tracking-[0.26em]" style={{ color: BRASS }}>Weddings &amp; celebrations · Pune</p>
              </Animate>
              <Animate delay={300} direction="up">
                <h1 className="text-white text-[36px] sm:text-[52px] md:text-[64px] lg:text-[72px] font-normal leading-[0.95] mb-5 sm:mb-8">
                  Every guest accounted for.<span className="text-white/45"> Every seat understood.</span>
                </h1>
              </Animate>
              <Animate delay={500} direction="up">
                <p className="text-white/80 text-[16px] sm:text-[18px] md:text-[20px] font-[450] leading-[1.3] max-w-[370px] mb-7 sm:mb-10">
                  Invitations, plus-ones and dietary needs for every wedding, answered, chased and counted automatically.
                </p>
              </Animate>
              <Animate delay={700} direction="up">
                <div className="flex flex-wrap gap-3 sm:gap-4">
                  <Link href="/events/new" className="inline-flex items-center justify-center h-[46px] sm:h-[51px] px-5 sm:px-[27px] bg-[#E9E9E9] rounded-[12px] text-[#0A0707] text-[14px] sm:text-[15.5px] font-[450] leading-[15.5px] transition-opacity hover:opacity-90">Create an event</Link>
                  <Link href="/command-centre" className="inline-flex items-center justify-center h-[46px] sm:h-[51px] px-5 sm:px-[27px] rounded-[12px] border border-white text-white text-[14px] sm:text-[15.5px] font-[450] leading-[15.5px] transition-opacity hover:opacity-80">See it in action</Link>
                </div>
              </Animate>
            </div>
            <RsvpCard />
          </div>
        </div>
      </div>
    </section>
  );
}

function Nav() {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [isOpen]);

  return (
    <>
      <nav className="w-full max-w-[1800px] mx-auto px-5 sm:px-8 md:px-[82px] pt-[20px] sm:pt-[30px] flex items-center justify-between relative z-50">
        <Animate delay={0} direction="down">
          <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Basil & Brass home">
            <svg width="28" height="28" viewBox="0 0 32 32" fill="none" className="sm:w-[32px] sm:h-[32px]" aria-hidden>
              <path d="M16 3.5c5 2.4 7.8 6.6 7.8 11.6S21 25 16 28.5C11 25 8.200 20 8.200 15.100S11 5.900 16 3.500Z" stroke="white" strokeWidth="1.5" />
              <path d="M16 8v18M16 14c-2.200-.7-4-2-4.900-4M16 19c2.200-.7 4-2 4.900-4" stroke={BRASS} strokeWidth="1.4" strokeLinecap="round" />
            </svg>
            <span className="whitespace-nowrap text-white text-[22px] sm:text-[26px] font-[450] leading-none tracking-[-0.02em]">Basil &amp; Brass</span>
          </Link>
        </Animate>

        <Animate delay={100} direction="down" className="hidden lg:block">
          <div className="h-[52px] px-6 flex items-center gap-[30px] bg-[rgba(10,7,7,0.35)] rounded-[11px] backdrop-blur-[17px]">
            <Link href="/command-centre" className="flex items-center gap-[5px] text-white/80 text-[14px] font-[450] leading-[14px] hover:text-white transition-colors">
              {LINKS[0].label}
              <ChevronDown className="w-[10px] h-[10px] opacity-80" aria-hidden />
            </Link>
            {LINKS.slice(1).map((l) => (
              <Link key={l.href} href={l.href} className="text-white/80 text-[14px] font-[450] leading-[14px] hover:text-white transition-colors">{l.label}</Link>
            ))}
          </div>
        </Animate>

        <Animate delay={200} direction="down" className="hidden lg:block">
          <div className="h-[52px] p-[3px] bg-[rgba(0,0,0,0.35)] rounded-[13px] backdrop-blur-[17px] flex items-center gap-[5px]">
            <Link href="/settings" className="inline-flex items-center h-[46px] px-6 rounded-[11px] text-white text-[14px] font-[450] leading-[14px] hover:bg-white/5 transition-colors">Settings</Link>
            <Link href="/events/new" className="inline-flex items-center h-[46px] px-6 bg-[#E9E9E9] rounded-[11px] text-[#0A0707] text-[14px] font-[450] leading-[14px] hover:bg-white transition-colors">Create event</Link>
          </div>
        </Animate>

        <Animate delay={100} direction="down" className="lg:hidden">
          <button className="w-[44px] h-[44px] flex items-center justify-center rounded-[11px] bg-[rgba(10,7,7,0.35)] backdrop-blur-[17px] transition-colors hover:bg-white/10" onClick={() => setIsOpen(!isOpen)} aria-label="Toggle menu" aria-expanded={isOpen}>
            <div className="relative w-5 h-5">
              <Menu className={`w-5 h-5 text-white absolute inset-0 transition-all duration-300 ease-out ${isOpen ? "opacity-0 rotate-90 scale-75" : "opacity-100 rotate-0 scale-100"}`} />
              <X className={`w-5 h-5 text-white absolute inset-0 transition-all duration-300 ease-out ${isOpen ? "opacity-100 rotate-0 scale-100" : "opacity-0 -rotate-90 scale-75"}`} />
            </div>
          </button>
        </Animate>
      </nav>

      <div className={`lg:hidden fixed inset-0 z-40 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] ${isOpen ? "visible" : "invisible"}`}>
        <div className={`absolute inset-0 bg-[#0A0E0B]/90 backdrop-blur-[24px] transition-opacity duration-500 ${isOpen ? "opacity-100" : "opacity-0"}`} onClick={() => setIsOpen(false)} />
        <div className={`absolute top-[76px] sm:top-[86px] left-4 right-4 sm:left-6 sm:right-6 bg-[rgba(17,16,15,0.6)] backdrop-blur-[30px] rounded-[20px] border border-white/[0.06] p-6 sm:p-8 transition-all duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] origin-top ${isOpen ? "opacity-100 translate-y-0 scale-100" : "opacity-0 -translate-y-4 scale-[0.97]"}`}>
          <div className="flex flex-col gap-1">
            {LINKS.map((l, i) => (
              <Link key={l.href} href={l.href} onClick={() => setIsOpen(false)}
                className={`flex items-center justify-between px-4 py-4 rounded-[12px] text-white/90 text-[18px] font-[450] hover:bg-white/[0.06] transition-all duration-300 ${isOpen ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-3"}`}
                style={{ transitionDelay: isOpen ? `${100 + i * 50}ms` : "0ms" }}>
                {l.label}
                {i === 0 && <ChevronDown className="w-4 h-4 opacity-50" aria-hidden />}
              </Link>
            ))}
          </div>
          <div className="h-px bg-white/10 my-5" />
          <div className={`flex flex-col gap-3 transition-all duration-300 ${isOpen ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"}`} style={{ transitionDelay: isOpen ? "350ms" : "0ms" }}>
            <Link href="/events/new" onClick={() => setIsOpen(false)} className="inline-flex items-center justify-center w-full h-[50px] bg-[#E9E9E9] rounded-[12px] text-[#0A0707] text-[15px] font-[450] transition-colors hover:bg-white">Create event</Link>
            <Link href="/settings" onClick={() => setIsOpen(false)} className="inline-flex items-center justify-center w-full h-[50px] rounded-[12px] border border-white/30 text-white text-[15px] font-[450] transition-colors hover:bg-white/5">Settings</Link>
          </div>
        </div>
      </div>
    </>
  );
}
