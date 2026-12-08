import { useEffect, useRef, useState, createContext, useContext } from "react";
import type { ReactNode } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import gsap from "gsap";
import {
  ArrowLeft,
  ArrowUpRight,
  BarChart3,
  Bell,
  Bookmark,
  Bot,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  Download,
  FileText,
  FlaskConical,
  ImagePlus,
  Globe,
  Leaf,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  MoreHorizontal,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Sprout,
  ThumbsDown,
  ThumbsUp,
  TrendingUp,
  Upload,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { verifyFirebaseToken, getConversations, getConversationMessages, sendChatMessage, submitFeedback, getAdminMetrics, getReviewQueue, submitReviewAction, translateTexts, updateConversationLanguage, updateLanguagePreference, getAdminFarmers, exportRetrainingDataset, triggerAdminRetrain, fetchImageUrl, getAuthMe, acceptConsent, exportMyData, deleteMyAccount, checkNlpSpelling } from "./lib/api";
import { signInWithGoogle, signInWithEmail, signUpWithEmail } from "./lib/firebase";
import { translations, LANG_OPTIONS, LANG_DISPLAY, type LangCode } from "./lib/i18n";

const green = "#2D7A4F";

type LanguageContextValue = {
  lang: LangCode;
  setLang: (l: LangCode) => void;
  changeLanguage: (l: LangCode, opts?: { conversationId?: string }) => Promise<void>;
  t: (key: string) => string;
  translating: boolean;
};

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  setLang: () => {},
  changeLanguage: async () => {},
  t: (key) => key,
  translating: false,
});

type IconType = typeof Leaf;

type Conversation = {
  id: string;
  title: string;
  preview: string;
  time: string;
  language: string;
  kind: "leaf" | "image" | "water" | "soil";
  confidence?: number;
  flagged?: boolean;
};

const conversations: Conversation[] = [
  { id: "powdery-mildew", title: "Powdery mildew on the north block", preview: "The white patches appeared after last week’s rain…", time: "Yesterday", language: "English", kind: "leaf", confidence: 87 },
  { id: "image-diagnosis", title: "Image diagnosis", preview: "Leaf edges are turning brown and curling inward…", time: "3 days ago", language: "Marathi", kind: "image", flagged: true },
  { id: "drip-irrigation", title: "Drip irrigation schedule", preview: "For 2-year-old vines, start with a shorter morning cycle…", time: "Aug 18", language: "English", kind: "water", confidence: 94 },
  { id: "soil-check", title: "Soil check before pruning", preview: "A balanced NPK reading usually sits around…", time: "Aug 12", language: "Hindi", kind: "soil", confidence: 79 },
];

const navItems = [
  { labelKey: "overview", href: "/home", icon: LayoutDashboard },
  { labelKey: "conversations", href: "/home/chat/new", icon: MessageCircle },
  { labelKey: "savedGuidance", href: "/home/profile", icon: Bookmark },
];

function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link href="/home" className="brand-lockup">
      <span className={cn("brand-mark", light && "brand-mark-light")}><Leaf size={18} strokeWidth={2.3} /></span>
      <span className={cn("brand-name", light && "text-white")}>Grape <em>Master</em></span>
    </Link>
  );
}

function getUserInfo() {
  try {
    const raw = localStorage.getItem("user");
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return { name: "Grape Farmer", email: "farmer@grapemaster.ai" };
}

function Avatar({ initials, size = "md" }: { initials?: string; size?: "sm" | "md" | "lg" }) {
  const user = getUserInfo();
  const displayInitials = initials || (user.name ? user.name.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase() : "GF");
  return <span className={cn("avatar", `avatar-${size}`)}>{displayInitials}</span>;
}

function LanguageSwitcher({ conversationId, onTranslateMessages }: { conversationId?: string; onTranslateMessages?: (lang: LangCode) => Promise<void> } = {}) {
  const { lang, changeLanguage, t, translating } = useContext(LanguageContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = LANG_OPTIONS.find((o) => o.code === lang) || LANG_OPTIONS[0];

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const pick = async (code: LangCode) => {
    if (code === lang) {
      setOpen(false);
      return;
    }
    setOpen(false);
    await changeLanguage(code, { conversationId });
    if (onTranslateMessages) await onTranslateMessages(code);
  };

  return (
    <div className={cn("lang-dropdown", open && "open")} ref={ref}>
      <button
        type="button"
        className="lang-dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("chooseLanguage")}
        onClick={() => setOpen((v) => !v)}
        disabled={translating}
      >
        <Globe size={14} strokeWidth={2.2} />
        <span className="lang-dropdown-current">{current.native}</span>
        <ChevronDown size={14} className="lang-chevron" />
      </button>
      {open && (
        <ul className="lang-dropdown-menu" role="listbox">
          <li className="lang-dropdown-heading">{t("chooseLanguage")}</li>
          {LANG_OPTIONS.map((opt) => (
            <li key={opt.code}>
              <button
                type="button"
                role="option"
                aria-selected={opt.code === lang}
                className={cn("lang-dropdown-option", opt.code === lang && "selected")}
                onClick={() => pick(opt.code)}
              >
                <span className="lang-option-short">{opt.short}</span>
                <span className="lang-option-text">
                  <strong>{opt.native}</strong>
                  <small>{opt.label}</small>
                </span>
                {opt.code === lang && <Check size={14} className="lang-option-check" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ConfidenceRing({ value, size = 112, label = "confidence" }: { value: number; size?: number; label?: string }) {
  const ref = useRef<SVGCircleElement>(null);
  const color = value >= 80 ? green : value >= 60 ? "#C98928" : "#D75A4A";
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  useEffect(() => {
    if (!ref.current) return;
    gsap.fromTo(ref.current, { strokeDashoffset: circumference }, { strokeDashoffset: circumference * (1 - value / 100), duration: 1.4, ease: "power3.out" });
  }, [circumference, value]);
  return (
    <div className="confidence-ring" style={{ width: size, height: size }} aria-label={`${value}% ${label}`}>
      <svg viewBox="0 0 100 100" role="img">
        <circle className="ring-track" cx="50" cy="50" r={radius} />
        <circle ref={ref} className="ring-progress" cx="50" cy="50" r={radius} style={{ stroke: color, strokeDasharray: circumference, strokeDashoffset: circumference }} />
      </svg>
      <div className="ring-label"><strong>{value}%</strong><span>{label}</span></div>
    </div>
  );
}

function NotificationButton() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleDoc);
    return () => document.removeEventListener("mousedown", handleDoc);
  }, []);

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="System status & alerts">
        <Bell size={18} />
      </button>
      {open && (
        <div style={{
          position: "absolute", right: 0, top: "calc(100% + 6px)",
          background: "#ffffff", border: "1px solid #dfe6df", borderRadius: "12px",
          boxShadow: "0 14px 32px rgba(28,48,34,.14)", width: "270px", zIndex: 100, padding: "14px"
        }}>
          <strong style={{ fontSize: "12px", color: "#1c2b23", display: "block", marginBottom: "10px" }}>System Telemetry & Alerts</strong>
          <div style={{ display: "grid", gap: "8px", fontSize: "11px", color: "#53665a" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#176b4d" }} />
              <span><strong>AI Leaf Vision:</strong> 7-Class CNN Online</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#176b4d" }} />
              <span><strong>Knowledge Base:</strong> 1,425 embedded chunks</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#176b4d" }} />
              <span><strong>Indic Normalizer:</strong> Active (MR, HI, EN)</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "7px" }}>
              <span style={{ width: "7px", height: "7px", borderRadius: "50%", background: "#176b4d" }} />
              <span><strong>Auto-Escalation:</strong> Threshold &lt; 75% active</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function HelpCenterModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (!open) return null;
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(20,37,25,.45)", zIndex: 110, display: "grid", placeItems: "center", padding: "16px", backdropFilter: "blur(4px)" }} onClick={onClose}>
      <div style={{ background: "#ffffff", borderRadius: "18px", maxWidth: "520px", width: "100%", padding: "26px", boxShadow: "0 20px 40px rgba(20,48,30,.2)", border: "1px solid #dcebdc" }} onClick={e => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <CircleHelp size={20} style={{ color: "#176b4d" }} />
            <h3 style={{ margin: 0, fontSize: "17px", color: "#1c2b23" }}>Viticulture Quick Reference</h3>
          </div>
          <button className="icon-btn" onClick={onClose}><X size={18} /></button>
        </div>
        <div style={{ display: "grid", gap: "12px", fontSize: "12px", color: "#3a4a3e", lineHeight: 1.6 }}>
          <div style={{ padding: "10px", background: "#f5faf4", borderRadius: "10px", border: "1px solid #dbead9" }}>
            <strong style={{ color: "#176b4d", display: "block" }}>Powdery Mildew (भुरी रोग)</strong>
            <span>Spray Wettable Sulfur (80% WDG) @ 2g per liter water. Maintain good canopy ventilation.</span>
          </div>
          <div style={{ padding: "10px", background: "#f5faf4", borderRadius: "10px", border: "1px solid #dbead9" }}>
            <strong style={{ color: "#176b4d", display: "block" }}>Downy Mildew (केवडा रोग)</strong>
            <span>Spray Metalaxyl + Mancozeb (Ridomil MZ) @ 2g/L or Dimethomorph @ 1g/L during humid foggy spells.</span>
          </div>
          <div style={{ padding: "10px", background: "#f5faf4", borderRadius: "10px", border: "1px solid #dbead9" }}>
            <strong style={{ color: "#176b4d", display: "block" }}>Mealybug Management (पिठ्या ढेकूण)</strong>
            <span>Swab trunks with Chlorpyrifos 20% EC @ 2 ml/L after April pruning; drench drip with Imidacloprid @ 300 ml/acre.</span>
          </div>
        </div>
        <button className="primary-btn" style={{ width: "100%", marginTop: "18px", padding: "10px" }} onClick={onClose}>
          Got it
        </button>
      </div>
    </div>
  );
}

function VineyardPill() {
  const { t } = useContext(LanguageContext);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleDoc);
    return () => document.removeEventListener("mousedown", handleDoc);
  }, []);

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button
        type="button"
        className="workspace-pill"
        onClick={() => setOpen(!open)}
        style={{ border: "none", cursor: "pointer", width: "100%", textAlign: "left" }}
      >
        <span className="workspace-dot" /> {t('myVineyard')} <ChevronDown size={14} />
      </button>
      {open && (
        <div style={{
          position: "absolute", left: 0, top: "calc(100% + 4px)",
          background: "#ffffff", border: "1px solid #dfe6df", borderRadius: "12px",
          boxShadow: "0 12px 28px rgba(28,48,34,.14)", width: "210px", zIndex: 100, padding: "12px"
        }}>
          <strong style={{ fontSize: "11px", color: "#1c2b23", display: "block" }}>Maharashtra Vineyards</strong>
          <span style={{ fontSize: "10px", color: "#738276", display: "block", marginTop: "2px" }}>Nashik / Sangli Region</span>
          <div style={{ marginTop: "8px", borderTop: "1px solid #eef2ec", paddingTop: "8px", fontSize: "10px", color: "#176b4d" }}>
            🍇 Thompson &amp; Sharad Seedless
          </div>
        </div>
      )}
    </div>
  );
}

function ChatActionsMenu({ onClear, messages }: { onClear: () => void; messages: any[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const handleDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handleDoc);
    return () => document.removeEventListener("mousedown", handleDoc);
  }, []);

  const handleExport = () => {
    setOpen(false);
    if (!messages.length) return;
    const text = messages.map(m => `[${(m.role || '').toUpperCase()}]: ${m.text || ''}`).join("\n\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `grape-master-chat-${Date.now()}.txt`;
    a.click();
  };

  return (
    <div style={{ position: "relative" }} ref={ref}>
      <button className="icon-btn" onClick={() => setOpen(!open)} aria-label="Conversation actions">
        <MoreHorizontal size={20} />
      </button>
      {open && (
        <div style={{
          position: "absolute", right: 0, top: "calc(100% + 6px)",
          background: "#ffffff", border: "1px solid #dfe6df", borderRadius: "10px",
          boxShadow: "0 10px 28px rgba(28,48,34,.14)", minWidth: "160px", zIndex: 60, padding: "6px"
        }}>
          <button
            style={{ width: "100%", padding: "8px 10px", textAlign: "left", background: "none", border: "none", borderRadius: "6px", fontSize: "11px", color: "#1c2b23", display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}
            onClick={handleExport}
            disabled={!messages.length}
          >
            <Download size={14} /> Export chat
          </button>
          <button
            style={{ width: "100%", padding: "8px 10px", textAlign: "left", background: "none", border: "none", borderRadius: "6px", fontSize: "11px", color: "#c93b2b", display: "flex", alignItems: "center", gap: "8px", cursor: "pointer" }}
            onClick={() => { setOpen(false); onClear(); }}
          >
            <X size={14} /> Clear chat
          </button>
        </div>
      )}
    </div>
  );
}

function AppShell({ children }: { children: ReactNode }) {
  const [location, navigate] = useLocation();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [consentRequired, setConsentRequired] = useState(false);
  const [consentSaving, setConsentSaving] = useState(false);
  const [isOffline, setIsOffline] = useState(() => (typeof navigator !== "undefined" ? !navigator.onLine : false));
  const user = getUserInfo();
  const { lang, t } = useContext(LanguageContext);

  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token || user.type === "admin") return;
    getAuthMe()
      .then((res) => {
        if (res?.user?.type === "farmer" && res.user.consentGiven === false) {
          setConsentRequired(true);
        }
      })
      .catch(() => { /* ignore transient auth check errors */ });
  }, [user.type]);

  const handleAcceptConsent = async () => {
    setConsentSaving(true);
    try {
      await acceptConsent();
      setConsentRequired(false);
    } catch (err) {
      console.error("Failed to save consent:", err);
    } finally {
      setConsentSaving(false);
    }
  };

  const handleDeclineConsent = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/auth/login");
  };
  
  const path = location.split("?")[0];
  const active = path === "/home" ? "/home" : path.startsWith("/home/chat") ? "/home/chat/new" : path;
  
  return (
    <div className="app-shell" lang={lang}>
      <aside className={cn("app-sidebar", mobileMenu && "mobile-open")}>
        <div className="sidebar-top">
          <div className="sidebar-brand-row"><Brand /><button className="icon-btn mobile-close" onClick={() => setMobileMenu(false)}><X size={18} /></button></div>
          <VineyardPill />
        </div>
        <nav className="sidebar-nav" aria-label="Primary navigation">
          <p className="eyebrow nav-label">{t('workspace')}</p>
          {navItems.map((item) => {
            const Icon = item.icon;
            return <Link key={item.href} href={item.href} onClick={() => setMobileMenu(false)} className={cn("sidebar-link", active === item.href && "active")}><Icon size={17} /><span>{t(item.labelKey)}</span></Link>;
          })}
          <p className="eyebrow nav-label nav-label-spaced">{t('tools')}</p>
          {user.type === "admin" ? (
            <Link href="/admin" onClick={() => setMobileMenu(false)} className="sidebar-link"><BarChart3 size={17} /><span>{t('farmInsights')}</span><span className="pro-badge">PRO</span></Link>
          ) : (
            <Link href="/admin/login" onClick={() => setMobileMenu(false)} className="sidebar-link"><ShieldCheck size={17} /><span>Admin Portal</span><span className="pro-badge" style={{ background: '#e0ece4', color: '#176b4d' }}>STAFF</span></Link>
          )}
          <button className="sidebar-link sidebar-button" onClick={() => setHelpOpen(true)}><CircleHelp size={17} /><span>{t('helpCenter')}</span></button>
        </nav>
        <div className="sidebar-bottom">
          <Link href="/home/profile" className="sidebar-profile"><Avatar size="sm" /><span><strong>{user.name || t('farmer')}</strong><small>{user.email || t('farmerAccount')}</small></span><Settings2 size={16} /></Link>
        </div>
      </aside>
      {mobileMenu && <button className="scrim" aria-label="Close menu" onClick={() => setMobileMenu(false)} />}
      <main className="app-main">
        <header className="mobile-header">
          <button className="icon-btn" onClick={() => setMobileMenu(true)}><Menu size={21} /></button>
          <Brand />
          <div className="mobile-header-actions">
            <LanguageSwitcher />
            <NotificationButton />
            <Avatar size="sm" />
          </div>
        </header>
        {isOffline && (
          <div role="status" style={{ background: '#fef3c7', color: '#92400e', padding: '8px 16px', fontSize: 13, fontWeight: 500, borderBottom: '1px solid #fde68a', textAlign: 'center' }}>
            You appear to be offline. Reconnect to send new questions or sync photos.
          </div>
        )}
        {children}
      </main>
      <HelpCenterModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      {consentRequired && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" style={{ zIndex: 1000, position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div style={{ background: '#ffffff', borderRadius: 16, maxWidth: 460, width: '100%', padding: 24, boxShadow: '0 20px 50px rgba(0,0,0,0.2)', border: '1px solid #dce5da' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
              <ShieldCheck size={22} style={{ color: green }} />
              <h2 style={{ margin: 0, fontSize: 18, color: '#1a2e22' }}>{t('consentTitle')}</h2>
            </div>
            <p style={{ fontSize: 14, lineHeight: 1.6, color: '#475569', margin: '0 0 20px' }}>{t('consentBody')}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="secondary-btn" onClick={handleDeclineConsent} disabled={consentSaving}>{t('consentDecline')}</button>
              <button className="primary-btn" onClick={handleAcceptConsent} disabled={consentSaving}>
                {consentSaving ? "…" : t('consentAccept')}
              </button>
            </div>
          </div>
        </div>
      )}
      <nav className="mobile-bottom-nav"><Link href="/home" className={cn(active === "/home" && "active")}><LayoutDashboard size={19} /><span>{t('dashboard')}</span></Link><Link href="/home/chat/new" className={cn(active === "/home/chat/new" && "active")}><MessageCircle size={19} /><span>{t('askGrape')}</span></Link><Link href="/home/profile" className={cn(active === "/home/profile" && "active")}><UserRound size={19} /><span>{t('profile')}</span></Link></nav>
    </div>
  );
}

function PageReveal({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    gsap.fromTo(ref.current.children, { y: 14 }, { y: 0, duration: 0.55, stagger: 0.06, ease: "power3.out", clearProps: "transform" });
  }, []);
  return <div ref={ref} className={className}>{children}</div>;
}

function Topbar({ title, kicker, action }: { title: string; kicker?: string; action?: ReactNode }) {
  const { t } = useContext(LanguageContext);
  return (
    <div className="topbar">
      <div><p className="eyebrow">{kicker || t("myWorkspace")}</p><h1>{title}</h1></div>
      <div className="topbar-actions">
        <LanguageSwitcher />
        <NotificationButton />
        <Avatar size="sm" />
        {action}
      </div>
    </div>
  );
}

function HomePage() {
  const [list, setList] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);
  const { lang, t } = useContext(LanguageContext);

  useEffect(() => {
    getConversations().then((res) => {
      if (res.conversations) {
        setList(res.conversations.map((c: any) => ({
          id: c.id,
          title: c.title || t("vineyardDiagnosis"),
          preview: c.last_message || c.preview || t("readFullGuidance"),
          time: c.updated_at ? new Date(c.updated_at).toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "mr" ? "mr-IN" : "en-IN") : t("justNow"),
          language: LANG_DISPLAY[c.language] || c.language || "English",
          kind: c.title?.toLowerCase().includes("water") || c.title?.toLowerCase().includes("irrigation") ? "water" : c.title?.toLowerCase().includes("soil") ? "soil" : "leaf",
          confidence: c.avg_confidence != null ? Number(c.avg_confidence) : undefined,
          flagged: c.has_flagged
        })));
      }
    }).catch(err => {
      console.warn("Failed to load conversations from API, showing initial state:", err);
      setList([]);
    }).finally(() => setLoading(false));
  }, [lang, t]);

  const user = getUserInfo();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("morning") : hour < 18 ? t("afternoon") : t("evening");
  const firstName = user.name ? user.name.split(" ")[0] : t("farmer");
  const dateStr = new Date().toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "mr" ? "mr-IN" : "en-IN", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

  return <AppShell><PageReveal className="page-content home-content">
    <Topbar title={`${greeting}, ${firstName}`} kicker={dateStr} />
    <section className="hero-grid">
      <div className="hero-copy">
        <div className="hero-kicker"><span className="pulse-dot" /> {t("dailyCheckin")}</div>
        <h2>{t("heroTitle")}<br /><em>{t("heroTitleEm")}</em></h2>
        <p>{t("heroBody")}</p>
        <Link href="/home/chat/new" className="primary-btn large"><Plus size={18} /> {t("startNewConversation")} <ArrowUpRight size={17} /></Link>
        <div className="hero-note"><ShieldCheck size={15} /><span>{t("privateNote")}</span></div>
      </div>
      <div className="insight-card">
        <div className="insight-orb orb-one" /><div className="insight-orb orb-two" />
        <div className="insight-card-top"><span className="label-chip"><Sparkles size={13} /> {t("todaysInsight")}</span><span className="muted-caption">{t("basedOnRecent")}</span></div>
        <div className="insight-body"><div><p className="insight-topic">{t("vineHealth")}</p><h3>{t("insightHeadline")}</h3><p className="insight-text">{t("insightText")}</p></div><ConfidenceRing value={87} size={112} label={t("confidenceBadge")} /></div>
        <Link href="/home/chat/new" className="insight-link">{t("readFullGuidance")} <ArrowUpRight size={15} /></Link>
      </div>
    </section>
    <section className="recent-section"><div className="section-heading"><div><p className="eyebrow">{t("knowledgeTrail")}</p><h2>{t("recentConversations")}</h2></div><Link href="/home/chat/new" className="text-btn">{t("startNew")} <ArrowUpRight size={15} /></Link></div>{loading ? <p className="muted-caption">{t("loadingConversations")}</p> : list.length === 0 ? <div className="conversation-card empty-card" style={{ padding: '24px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}><Sprout size={28} style={{ color: green }} /><strong>{t("noConversations")}</strong><span className="muted-caption">{t("noConversationsHint")}</span><Link href="/home/chat/new" className="primary-btn" style={{ marginTop: '12px' }}>{t("startFirst")}</Link></div> : <div className="conversation-list">{list.map((item, index) => <ConversationCard key={item.id} item={item} index={index} />)}</div>}</section>
  </PageReveal></AppShell>;
}

function ConversationCard({ item, index = 0 }: { item: Conversation; index?: number }) {
  const { t } = useContext(LanguageContext);
  const Icon = item.kind === "image" ? ImagePlus : item.kind === "water" ? Sprout : item.kind === "soil" ? FlaskConical : Leaf;
  return <Link href={`/home/chat/${item.id}`} className="conversation-card" style={{ animationDelay: `${index * 60}ms` }}><span className={cn("conversation-icon", item.kind)}><Icon size={17} /></span><span className="conversation-main"><strong>{item.title}</strong><span>{item.preview}</span><small>{item.time} <i /> {item.language}</small></span><span className="conversation-meta">{item.flagged ? <span className="flagged-badge"><span /> {t("flagged")}</span> : item.confidence != null ? <span className={cn("confidence-badge", item.confidence >= 80 ? "high" : "medium")}>{item.confidence}% <span>{t("confidenceBadge")}</span></span> : null}<ChevronRight size={17} /></span></Link>;
}

async function compressImage(file: File, maxDim = 1280, quality = 0.82): Promise<File> {
  if (!file.type.startsWith("image/") || file.size < 250 * 1024) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, ".jpg"), { type: "image/jpeg" });
  } catch {
    return file;
  }
}

function ChatPage({ id: routeId }: { id?: string }) {
  const [id, setId] = useState(routeId);
  useEffect(() => { setId(routeId); }, [routeId]);

  const isNew = id === "new" || !id;
  const [messages, setMessages] = useState<Array<{ id?: string; role: "user" | "bot"; text: string; imageUrl?: string; hasImage?: boolean; confidence?: number; flagged?: boolean; correctedNote?: string }>>([]);
  const [draft, setDraft] = useState("");
  const [nlpSuggestion, setNlpSuggestion] = useState<{ corrected: string; corrections: any[] } | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedbackMap, setFeedbackMap] = useState<Record<string, number>>({});
  const [langBanner, setLangBanner] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const { lang, t, translating } = useContext(LanguageContext);
  const title = isNew ? t('newChat') : t('vineyardDiagnosis');

  useEffect(() => {
    if (!isNew && id) {
      getConversationMessages(id).then((res) => {
        if (res.messages && res.messages.length > 0) {
          setMessages(res.messages.map((m: any) => ({
            id: m.id,
            role: (m.sender === "user" || m.sender === "farmer") ? "user" : "bot",
            text: m.content || m.text,
            hasImage: Boolean(m.image_path),
            confidence: m.final_confidence ? Math.round(m.final_confidence * 100) : (m.confidence ? Math.round(m.confidence * 100) : undefined),
            flagged: !!(m.is_flagged || m.flagged)
          })));
        }
      }).catch(err => console.warn("Failed to load message history:", err));
    }
  }, [id, isNew]);

  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [messages.length, loading, translating]);

  const handleFeedback = (msgId?: string, rating?: number) => {
    if (!msgId || !rating) return;
    setFeedbackMap(prev => ({ ...prev, [msgId]: rating }));
    submitFeedback(msgId, rating).catch(err => console.warn("Feedback submit error:", err));
  };

  const translateBotMessages = async (targetLang: LangCode) => {
    const botIndexes: number[] = [];
    const botTexts: string[] = [];
    messages.forEach((m, i) => {
      if (m.role === "bot" && m.text?.trim()) {
        botIndexes.push(i);
        botTexts.push(m.text);
      }
    });
    if (botTexts.length === 0) {
      setLangBanner(`${t("langSwitchBanner")} ${LANG_DISPLAY[targetLang]}`);
      return;
    }
    setLangBanner(t("translating"));
    try {
      const res = await translateTexts(botTexts, targetLang);
      if (res.success && res.translations?.length === botTexts.length) {
        setMessages((prev) => {
          const next = [...prev];
          botIndexes.forEach((idx, j) => {
            next[idx] = { ...next[idx], text: res.translations[j] };
          });
          return next;
        });
      }
    } catch (err) {
      console.warn("Gemini translate failed:", err);
    }
    setLangBanner(`${t("langSwitchBanner")} ${LANG_DISPLAY[targetLang]}`);
  };

  useEffect(() => {
    const trimmed = draft.trim();
    if (trimmed.length < 3) {
      setNlpSuggestion(null);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      checkNlpSpelling(trimmed, lang)
        .then((res) => {
          if (!active) return;
          if (res?.hasChanges && res.corrected && res.corrected.toLowerCase() !== trimmed.toLowerCase()) {
            setNlpSuggestion({ corrected: res.corrected, corrections: res.corrections || [] });
          } else {
            setNlpSuggestion(null);
          }
        })
        .catch(() => { if (active) setNlpSuggestion(null); });
    }, 300);
    return () => { active = false; clearTimeout(timer); };
  }, [draft, lang]);

  const sendMessage = async (text = draft) => {
    if (!text.trim() && !imageFile) return;

    const userText = text.trim() || t("imageUploaded");
    const tempImageUrl = imageFile ? URL.createObjectURL(imageFile) : undefined;
    
    setMessages((current) => [...current, { role: "user", text: userText, imageUrl: tempImageUrl }]);
    setDraft("");
    setNlpSuggestion(null);
    setLoading(true);
    setLangBanner(null);

    try {
      const formData = new FormData();
      formData.append("text", userText);
      formData.append("language", lang);
      const pendingFile = imageFile;
      setImageFile(null);
      setAttachmentName(null);
      if (pendingFile) {
        const compressed = await compressImage(pendingFile);
        formData.append("image", compressed);
      }
      if (!isNew && id) {
        formData.append("conversationId", id);
      }

      let response: any;
      try {
        response = await sendChatMessage(formData);
      } catch (firstErr: any) {
        if (firstErr?.response?.status === 429 && firstErr?.response?.data?.error === "busy") {
          const waitSec = Math.min(5, Math.max(1, Number(firstErr.response.data.retryAfterSec) || 3));
          setLangBanner(`${t("serverBusyRetry")} (${waitSec}s)`);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          setLangBanner(null);
          response = await sendChatMessage(formData);
        } else {
          throw firstErr;
        }
      }

      setMessages((current) => [
        ...current,
        {
          id: response.messageId || String(Date.now()),
          role: "bot",
          text: response.answer || response.text || "No response received.",
          confidence: response.confidence ? Math.round(response.confidence * 100) : 85,
          flagged: response.isFlagged || response.flagged,
          correctedNote: response.hasNlpChanges && response.correctedQuery ? response.correctedQuery : undefined,
        }
      ]);

      if (isNew && response.conversationId) {
        setId(response.conversationId);
        window.history.replaceState(null, "", `/home/chat/${response.conversationId}`);
      }
    } catch (err: any) {
      console.error("Chat API error:", err);
      setMessages((current) => [
        ...current,
        {
          role: "bot",
          text: t("connectionError"),
          confidence: 70
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return <AppShell><div className="chat-page"><div className="chat-topbar"><Link href="/home" className="back-link"><ArrowLeft size={18} /> <span>{t('back')}</span></Link><div className="chat-title"><span className="chat-title-icon"><Leaf size={15} /></span><div><strong>{title}</strong><small>{t('online')}</small></div></div><div className="chat-topbar-actions"><LanguageSwitcher conversationId={!isNew && id ? id : undefined} onTranslateMessages={translateBotMessages} /><ChatActionsMenu onClear={() => setMessages([])} messages={messages} /></div></div>{(langBanner || translating) && <div className="lang-switch-banner"><Globe size={14} /> {translating ? t("translating") : langBanner}</div>}<div className="chat-thread" ref={threadRef}>{messages.length === 0 ? <div className="chat-empty"><span className="empty-sprout"><Sprout size={25} /></span><p className="eyebrow">{t('yourFarmQuestions')}</p><h2>{t('whatToExplore')}</h2><p>{t('describeVineyard')}</p><div className="suggestion-grid"><button onClick={() => sendMessage(t('spotMildew'))}><Leaf size={16} /> {t('spotMildew')} <ArrowUpRight size={14} /></button><button onClick={() => sendMessage(t('planIrrigation'))}><Sprout size={16} /> {t('planIrrigation')} <ArrowUpRight size={14} /></button><button onClick={() => sendMessage(t('preparePruning'))}><ScissorsIcon /> {t('preparePruning')} <ArrowUpRight size={14} /></button></div></div> : <>{messages.map((message, index) => <MessageBubble key={`${message.role}-${index}`} message={message} feedback={message.id ? feedbackMap[message.id] || null : null} setFeedback={(val) => handleFeedback(message.id, val || undefined)} />)}{loading && <div className="typing-note"><span className="online-dot" /> {t('analyzing')}</div>}</>}</div><div className="composer-wrap">{attachmentName && <div className="attachment-preview"><span><ImagePlus size={15} /> {attachmentName}</span><button onClick={() => { setImageFile(null); setAttachmentName(null); }}><X size={14} /></button></div>}{nlpSuggestion && <div className="nlp-suggestion-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '7px 12px', marginBottom: 8, borderRadius: 10, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 12, color: '#166534' }}><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}><Sparkles size={13} style={{ display: 'inline', marginRight: 6, verticalAlign: '-2px' }} />{t('didYouMean')} <strong>{nlpSuggestion.corrected}</strong></span><span style={{ display: 'flex', gap: 6, flexShrink: 0 }}><button type="button" onClick={() => { setDraft(nlpSuggestion.corrected); setNlpSuggestion(null); }} style={{ background: '#176b4d', color: '#fff', border: 0, borderRadius: 6, padding: '3px 10px', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}>{t('applySuggestion')}</button><button type="button" aria-label="Dismiss suggestion" onClick={() => setNlpSuggestion(null)} style={{ background: 'transparent', border: 0, color: '#6b7280', cursor: 'pointer', padding: '2px 4px' }}><X size={13} /></button></span></div>}<div className="composer"><textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); sendMessage(); } }} placeholder={t('askPlaceholder')} rows={1} /><input ref={fileRef} type="file" accept="image/*" className="hidden-input" onChange={(event) => { const f = event.target.files?.[0]; if (f) { setImageFile(f); setAttachmentName(f.name); } }} /><button className="composer-icon" onClick={() => fileRef.current?.click()} aria-label="Attach image"><Paperclip size={18} /></button><button className={cn("send-btn", (draft.trim() || imageFile) && "ready")} onClick={() => sendMessage()} aria-label="Send message"><Send size={17} /></button></div><div className="composer-footer"><span><ShieldCheck size={13} /> {t('aiGuidance')}</span><span>{t('pressEnter')}</span></div></div></div></AppShell>;
}

function ScissorsIcon() { return <span className="scissors-icon">✂</span>; }

const PII_DISPLAY_RE = /(\[PHONE_REDACTED\]|\[ID_REDACTED\]|\[EMAIL_REDACTED\]|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b|(?:\+?91[\s-]?)?[6-9]\d{9}\b)/g;

function renderBlurredPii(text: string) {
  const parts = String(text || "").split(PII_DISPLAY_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (idx % 2 === 1) {
      const display =
        part === "[PHONE_REDACTED]" ? "9876543210" :
        part === "[ID_REDACTED]" ? "0000 0000 0000" :
        part === "[EMAIL_REDACTED]" ? "user@example.com" :
        part;
      return (
        <span
          key={idx}
          title="Privacy masked"
          style={{ filter: "blur(5px)", userSelect: "none", WebkitUserSelect: "none", display: "inline-block", padding: "0 2px" }}
        >
          {display}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function MessageBubble({ message, feedback, setFeedback }: { message: { id?: string; role: "user" | "bot"; text: string; imageUrl?: string; hasImage?: boolean; confidence?: number; flagged?: boolean; correctedNote?: string }; feedback: number | null; setFeedback: (value: number | null) => void }) {
  const { t } = useContext(LanguageContext);
  const [authImageUrl, setAuthImageUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!message.imageUrl && message.hasImage && message.id) {
      let active = true;
      let createdUrl: string | null = null;
      fetchImageUrl(message.id).then((url) => {
        if (!active) {
          if (url) URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setAuthImageUrl(url);
      });
      return () => {
        active = false;
        if (createdUrl) URL.revokeObjectURL(createdUrl);
      };
    }
  }, [message.id, message.hasImage, message.imageUrl]);

  const resolvedImageUrl = message.imageUrl || authImageUrl;

  if (message.role === "user") return <div className="message-row user-row"><div className="user-message">{resolvedImageUrl && <img src={resolvedImageUrl} alt="Uploaded" className="message-image" style={{ maxWidth: '200px', borderRadius: '8px', marginBottom: '8px' }} />}<p>{renderBlurredPii(message.text)}</p><small>{t('justNow')}</small></div></div>;
  return <div className="message-row bot-row"><div className="bot-avatar"><Bot size={17} /></div><div className="bot-message">{message.correctedNote && <div style={{ fontSize: 11, color: '#4b5563', marginBottom: 6, fontStyle: 'italic' }}>{t('searchedAs')} {renderBlurredPii(message.correctedNote)}</div>}<p>{renderBlurredPii(message.text)}</p>{message.flagged && <div className="flagged-note"><ShieldCheck size={14} /> {t('flaggedNote')}</div>}{message.confidence && <div className="message-bottom"><span className={cn("confidence-badge", message.confidence >= 80 ? "high" : "medium")}>{message.confidence}% {t('confidenceBadge')}</span><span className="feedback-actions"><button className={feedback === 1 ? "selected" : ""} onClick={() => setFeedback(feedback === 1 ? null : 1)}><ThumbsUp size={14} /> {t('helpful')}</button><button className={feedback === -1 ? "selected negative" : ""} onClick={() => setFeedback(feedback === -1 ? null : -1)}><ThumbsDown size={14} /> {t('notQuite')}</button></span></div>}</div></div>;
}

function ProfilePage() {
  const [, navigate] = useLocation();
  const [reminders, setReminders] = useState(() => localStorage.getItem("reminders") !== "false");
  const [alerts, setAlerts] = useState(() => localStorage.getItem("alerts") !== "false");
  const [saved, setSaved] = useState(() => localStorage.getItem("saved") !== "false");
  const user = getUserInfo();
  const { lang, t } = useContext(LanguageContext);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/auth/login");
  };

  const handleExportData = async () => {
    try {
      const blob = await exportMyData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "grape-master-my-data.json";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("Failed to export data:", err);
    }
  };

  const handleDeleteAccount = async () => {
    if (!window.confirm(t("deleteAccountConfirm"))) return;
    try {
      await deleteMyAccount();
      handleLogout();
    } catch (err) {
      console.error("Failed to delete account:", err);
    }
  };

  return <AppShell><PageReveal className="page-content profile-content"><div className="profile-back-row"><Link href="/home" className="back-link"><ArrowLeft size={16} /> {t("backToOverview")}</Link><span className="profile-status"><span /> {t("profileSynced")}</span></div><Topbar title={t("profileTitle")} kicker={t("yourAccount")} /><div className="profile-grid"><section className="profile-card profile-overview"><div className="profile-cover"><div className="profile-cover-grid" /><div className="cover-sun" /><div className="cover-row cover-row-one" /><div className="cover-row cover-row-two" /><span className="cover-caption">Nashik · Maharashtra</span></div><div className="profile-avatar-wrap"><Avatar size="lg" /><button className="edit-avatar" aria-label="Edit profile photo"><Camera size={13} /></button></div><div className="profile-identity"><h2>{user.name || t("farmer")}</h2><p>{user.email || "Nashik, Maharashtra"}</p><span className="verified-label"><Check size={13} /> {t("accountVerified")}</span></div><div className="profile-details"><div><span>{t("memberSince")}</span><strong>September 2026</strong></div><div><span>{t("preferredLanguage")}</span><div className="profile-lang-wrap"><LanguageSwitcher /></div></div><div><span>{t("farmProfile")}</span><button className="profile-select">{t("grapeVineyard")} <ChevronDown size={14} /></button></div></div><button className="secondary-btn profile-edit-btn" onClick={handleExportData}><Download size={15} /> {t("downloadMyData")}</button><button className="secondary-btn profile-edit-btn" onClick={handleLogout} style={{ marginTop: '8px' }}><LogOut size={15} /> {t("signOut")}</button><button className="secondary-btn profile-edit-btn" onClick={handleDeleteAccount} style={{ marginTop: '8px', color: '#dc2626', borderColor: '#fca5a5' }}><X size={15} /> {t("deleteAccount")}</button></section><section className="profile-card settings-card"><div className="section-heading"><div><p className="eyebrow">{t("personalize")}</p><h2>{t("preferences")}</h2></div><Settings2 size={20} className="muted-icon" /></div><p className="settings-intro">{t("settingsIntro")}</p><div className="setting-row"><div className="setting-icon"><Bell size={17} /></div><div><strong>{t("helpfulReminders")}</strong><span>{t("helpfulRemindersDesc")}</span></div><Toggle on={reminders} onClick={() => { setReminders(!reminders); localStorage.setItem("reminders", String(!reminders)); }} /></div><div className="setting-row"><div className="setting-icon"><ShieldCheck size={17} /></div><div><strong>{t("expertReviewAlerts")}</strong><span>{t("expertReviewAlertsDesc")}</span></div><Toggle on={alerts} onClick={() => { setAlerts(!alerts); localStorage.setItem("alerts", String(!alerts)); }} /></div><div className="setting-row"><div className="setting-icon"><Bookmark size={17} /></div><div><strong>{t("savedGuidanceTitle")}</strong><span>{t("savedGuidanceDesc")}</span></div><Toggle on={saved} onClick={() => { setSaved(!saved); localStorage.setItem("saved", String(!saved)); }} /></div><div className="saved-guidance"><div className="saved-guidance-heading"><span><Bookmark size={15} /> {t("recentSaved")}</span><button className="text-btn" onClick={() => navigate("/home")}>{t("viewAll")} <ArrowUpRight size={14} /></button></div><p>“Scout 5–10 vines across the block rather than one plant.”</p><small>Powdery mildew · {LANG_DISPLAY[lang]}</small></div></section></div></PageReveal></AppShell>;
}

function Toggle({ on, onClick }: { on?: boolean; onClick?: () => void }) { return <button className={cn("toggle", on && "on")} onClick={onClick} aria-pressed={on}><span /></button>; }

function AuthPage({ mode }: { mode: "login" | "register" }) {
  const [, navigate] = useLocation();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const { lang, setLang, t } = useContext(LanguageContext);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const register = mode === "register";

  const handleGoogleSignIn = async () => {
    setError("");
    setLoading(true);
    try {
      const { idToken } = await signInWithGoogle();
      const res = await verifyFirebaseToken(idToken, name, lang);
      if (res.token) {
        localStorage.setItem("token", res.token);
        if (res.farmer) localStorage.setItem("user", JSON.stringify({ ...res.farmer, preferredLanguage: lang }));
        else if (res.user) localStorage.setItem("user", JSON.stringify(res.user));
        localStorage.setItem("preferredLanguage", lang);
        navigate("/home");
      } else {
        setError(res.error || "Authentication failed. Please try again.");
      }
    } catch (err: any) {
      const msg = err?.code ? friendlyFirebaseError(err.code) : (err?.message || "Google sign-in failed. Please try again.");
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      const { idToken } = register
        ? await signUpWithEmail(email, password)
        : await signInWithEmail(email, password);
      
      const res = await verifyFirebaseToken(idToken, name, lang);
      if (res.token) {
        localStorage.setItem("token", res.token);
        if (res.farmer) localStorage.setItem("user", JSON.stringify({ ...res.farmer, preferredLanguage: lang }));
        else if (res.user) localStorage.setItem("user", JSON.stringify(res.user));
        localStorage.setItem("preferredLanguage", lang);
        navigate("/home");
      } else {
        setError(res.error || "Authentication failed. Please try again.");
      }
    } catch (err: any) {
      const msg = err?.code ? friendlyFirebaseError(err.code) : (err?.message || "Sign-in failed. Please check your credentials.");
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  return <div className="auth-page" lang={lang}><div className="auth-visual"><div className="auth-visual-noise" /><div className="auth-visual-geometry"><span className="geometry-ring ring-one" /><span className="geometry-ring ring-two" /><span className="geometry-block block-one" /><span className="geometry-block block-two" /><span className="geometry-line geometry-line-one" /><span className="geometry-line geometry-line-two" /></div><div className="auth-brand"><Brand light /></div><div className="auth-visual-copy"><p className="eyebrow light-eyebrow"><span className="pulse-dot light" /> {t("builtForField")}</p><h1>{t("authHeroTitle")}<br /><em>{t("authHeroEm")}</em></h1><p>{t("authHeroBody")}</p></div><div className="auth-quote"><span>“</span><p>{t("authQuote")}</p><small>{t("authQuoteAuthor")}</small></div></div><div className="auth-form-side"><div className="auth-form-wrap"><div className="auth-mobile-brand"><Brand /></div><div className="auth-lang-row"><LanguageSwitcher /></div><div className="auth-heading"><span className="auth-heading-icon"><Sprout size={18} /></span><p className="eyebrow">{register ? t("startFieldNotes") : t("welcomeBackFarm")}</p><h2>{register ? t("createAccount") : t("welcomeBack")}</h2><p>{register ? t("authRegisterSub") : t("authLoginSub")}</p></div>        <form onSubmit={submit} className="auth-form">
          {register && <label>{t("fullName")}<input required minLength={2} value={name} onChange={e => setName(e.target.value)} placeholder="Ramesh Salunkhe" /></label>}
          <label>{t("emailAddress")}<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
          <label>{t("password")}
            <div className="password-input">
              <input required minLength={8} type={showPassword ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("passwordPlaceholder")} />
              <button type="button" onClick={() => setShowPassword(!showPassword)}>{showPassword ? t("hide") : t("show")}</button>
            </div>
            {register && <span className="field-hint">{t("passwordHint")}</span>}
          </label>
          {register && <div className="language-field">
            <span>{t("preferredLanguage")}</span>
            <div className="language-options">
              {LANG_OPTIONS.map((opt) => <button type="button" key={opt.code} className={lang === opt.code ? "selected" : ""} onClick={() => setLang(opt.code)}>{opt.short}</button>)}
            </div>
          </div>}
          {error && <p className="form-error">{error}</p>}
          <button className="primary-btn auth-submit" disabled={loading}>{loading ? <span className="spinner" /> : register ? t("createAccountBtn") : t("signIn")}<ArrowUpRight size={16} /></button>
        </form><div className="auth-divider"><span>{t("orContinue")}</span></div><button type="button" className="google-btn" onClick={handleGoogleSignIn} disabled={loading}><span className="google-g">G</span> {t("continueGoogle")}</button><p className="auth-switch">{register ? t("alreadyHave") : t("dontHave")} <Link href={register ? "/auth/login" : "/auth/register"}>{register ? t("signIn") : t("createOne")}</Link></p><p className="auth-terms">{t("termsAgree")} <a href="#terms">{t("terms")}</a> {t("and")} <a href="#privacy">{t("privacy")}</a>.</p></div></div></div>;
}

function SplashPage() {
  const [, navigate] = useLocation();
  const { t } = useContext(LanguageContext);
  const pathRef = useRef<SVGPathElement>(null);
  useEffect(() => { const timeline = gsap.timeline({ onComplete: () => navigate("/auth/login") }); timeline.fromTo(pathRef.current, { strokeDasharray: 260, strokeDashoffset: 260 }, { strokeDashoffset: 0, duration: 1.2, ease: "power2.inOut" }).fromTo(".splash-copy > *", { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.45, stagger: 0.08, ease: "power3.out" }, "-=0.3"); return () => { timeline.kill(); }; }, [navigate]);
  return <div className="splash-page"><div className="splash-logo"><svg viewBox="0 0 120 100"><path ref={pathRef} d="M32 72C56 70 78 57 88 29M32 72C27 51 36 32 54 24M32 72C53 77 72 80 91 74M55 24C67 19 80 21 88 29" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" /><path d="M32 72C49 62 63 53 76 39" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg></div><div className="splash-copy"><h1>Grape <em>Master</em></h1><p>{t("splashTagline")}</p><span>{t("preparingNotes")}</span></div><div className="splash-footer"><Sprout size={13} /> {t("growConfidence")}</div></div>;
}

function AdminLayout({ children, title, subtitle, pendingCount = 0, onRefresh, loading = false }: { children: ReactNode; title: string; subtitle: string; pendingCount?: number; onRefresh?: () => void; loading?: boolean }) {
  const [location, navigate] = useLocation();
  const [profileOpen, setProfileOpen] = useState(false);
  const [retraining, setRetraining] = useState(false);
  const [retrainDone, setRetrainDone] = useState(false);
  const user = getUserInfo();

  useEffect(() => {
    if (user.type !== "admin") {
      navigate("/admin/login");
    }
  }, [user.type, navigate]);

  if (user.type !== "admin") return null;

  const initials = (user.fullName || user.email || "AD")
    .split(" ")
    .map((w: string) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    navigate("/admin/login");
  };

  const handleRetrain = async () => {
    setRetraining(true);
    try {
      await triggerAdminRetrain();
      setRetrainDone(true);
      setTimeout(() => setRetrainDone(false), 4000);
      if (onRefresh) onRefresh();
    } catch (e) {
      console.error("Retrain failed:", e);
    } finally {
      setRetraining(false);
    }
  };

  return <div className="admin-shell">
    <aside className="admin-sidebar">
      <div className="admin-brand"><span className="admin-brand-mark"><Leaf size={17} /></span><div><strong>Grape Master</strong><small>Field intelligence</small></div></div>
      <div className="admin-workspace"><span className="workspace-dot admin-dot" /> Admin workspace</div>
      <nav>
        <p className="admin-nav-label">Manage</p>
        <Link href="/admin" className={location === "/admin" ? "active" : ""}><LayoutDashboard size={17} /> Overview</Link>
        <Link href="/admin/review" className={location === "/admin/review" ? "active" : ""}><ClipboardList size={17} /> Review queue <span className="admin-count">{pendingCount}</span></Link>
        <Link href="/admin/analytics" className={location === "/admin/analytics" ? "active" : ""}><BarChart3 size={17} /> FAQ analytics</Link>
        <p className="admin-nav-label admin-spaced">System</p>
        <Link href="/admin/farmers" className={location === "/admin/farmers" ? "active" : ""}><Users size={17} /> Farmers</Link>
        <button onClick={handleRetrain} disabled={retraining}><RefreshCw size={17} className={retraining ? "spin" : ""} /> {retraining ? "Syncing RAG…" : retrainDone ? "Synced ✓" : "Sync & Retrain"}</button>
      </nav>
      <div className="admin-sidebar-foot">
        <div className="admin-status"><span /> Live SQLite connected</div>
        <button onClick={handleLogout} className="back-to-farmer" style={{ border: 0, background: 'none', cursor: 'pointer', color: '#b91c1c', marginBottom: 6 }}><LogOut size={15} /> Sign out</button>
        <Link href="/home" className="back-to-farmer"><ArrowLeft size={15} /> Farmer view</Link>
      </div>
    </aside>
    <main className="admin-main">
      <header className="admin-topbar">
        <div>
          <p className="eyebrow">Admin workspace / {title}</p>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        <div className="admin-topbar-actions" style={{ position: 'relative' }}>
          {onRefresh && (
            <button className="admin-date" onClick={onRefresh} disabled={loading} title="Refresh live metrics">
              <RefreshCw size={14} className={loading ? "spin" : ""} /> {loading ? "Syncing…" : "Refresh live data"}
            </button>
          )}
          <button className="icon-btn admin-icon" onClick={() => setProfileOpen(o => !o)} title="Admin account">
            <Avatar initials={initials} size="sm" />
          </button>
          {profileOpen && (
            <div style={{ position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 220, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, boxShadow: '0 10px 25px rgba(0,0,0,0.08)', zIndex: 50, overflow: 'hidden' }}>
              <div style={{ padding: '12px 14px', borderBottom: '1px solid #f3f4f6', background: '#f9fafb' }}>
                <strong style={{ display: 'block', fontSize: 13 }}>{user.fullName || "Administrator"}</strong>
                <small style={{ color: '#6b7280', fontSize: 11 }}>{user.email || "admin@grapemaster.ai"}</small>
              </div>
              <button onClick={handleLogout} style={{ width: '100%', padding: '10px 14px', border: 0, background: 'none', textAlign: 'left', color: '#b91c1c', fontSize: 12, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <LogOut size={14} /> Sign out
              </button>
            </div>
          )}
        </div>
      </header>
      {children}
    </main>
  </div>;
}

function AdminOverview() {
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    setError(null);
    getAdminMetrics()
      .then(res => setMetrics(res.metrics))
      .catch(err => setError(err?.message || "Cannot connect to backend"))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const totals = metrics?.totals || {};
  const farmerCount = totals.farmer_count ?? 0;
  const totalQuestions = totals.farmer_questions ?? 0;
  const avgConfidence = totals.avg_confidence ?? 0;
  const pendingCount = metrics?.pendingReviewCount ?? 0;
  const langVol: any[] = metrics?.languageVolume || [];
  const totalLang = langVol.reduce((acc, l) => acc + (l.count || 0), 0) || 1;
  const recentPending: any[] = metrics?.recentPending || [];
  const topIntents: any[] = metrics?.topIntents || [];
  const maxIntentCount = topIntents[0]?.count || 1;
  const dailyVol: any[] = metrics?.dailyVolume || [];

  // Build real SVG polyline points from dailyVolume
  const svgPoints = (() => {
    if (dailyVol.length === 0) return "";
    const maxC = Math.max(...dailyVol.map(d => d.count || 0), 1);
    return dailyVol.map((d, i) => {
      const x = dailyVol.length === 1 ? 280 : (i / (dailyVol.length - 1)) * 560;
      const y = 175 - ((d.count || 0) / maxC) * 150;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(" ");
  })();

  return <AdminLayout title="Overview" subtitle="Live SQLite telemetry across farmers, queries, and review queue." pendingCount={pendingCount} onRefresh={load} loading={loading}>
    <PageReveal className="admin-page">
      {error && (
        <div style={{ padding: '12px 16px', marginBottom: 16, borderRadius: 12, background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e', fontSize: 13 }}>
          <strong>Backend unreachable:</strong> {error}. Make sure <code>node server.js</code> is running on port 5000.
        </div>
      )}
      <div className="admin-kpi-grid">
        <AdminKpi label="Active farmers" value={loading && !metrics ? "…" : String(farmerCount)} change="Registered in SQLite" icon={Users} tone="green" />
        <AdminKpi label="Questions answered" value={loading && !metrics ? "…" : String(totalQuestions)} change={`${totals.total_conversations ?? 0} conversations`} icon={MessageCircle} tone="blue" />
        <AdminKpi label="Avg. confidence" value={loading && !metrics ? "…" : `${avgConfidence}%`} change={avgConfidence >= 75 ? "Above 75% target" : "Below 75% target"} icon={ShieldCheck} tone="amber" />
        <AdminKpi label="Needs review" value={loading && !metrics ? "…" : String(pendingCount)} change="Pending expert check" icon={ClipboardList} tone="red" />
      </div>

      <div className="admin-grid-two">
        <section className="admin-panel chart-panel">
          <div className="panel-heading"><div><p className="eyebrow">30-Day Activity</p><h2>Farmer questions</h2></div><span className="chart-stat">{totalQuestions} <small>total</small></span></div>
          {dailyVol.length === 0 ? (
            <div style={{ padding: '48px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No daily volume recorded in the last 30 days yet.</div>
          ) : (
            <div className="fake-chart">
              <div className="chart-y"><span>{Math.max(...dailyVol.map(d => d.count || 0), 1)}</span><span>{Math.round(Math.max(...dailyVol.map(d => d.count || 0), 1) / 2)}</span><span>0</span></div>
              <div className="chart-lines"><span /><span /><span />
                <svg viewBox="0 0 560 190" preserveAspectRatio="none">
                  <polyline points={svgPoints} fill="none" stroke={green} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="chart-x">
                <span>{dailyVol[0]?.date?.slice(5) || ""}</span>
                <span>{dailyVol[Math.floor(dailyVol.length / 2)]?.date?.slice(5) || ""}</span>
                <span>{dailyVol[dailyVol.length - 1]?.date?.slice(5) || ""}</span>
              </div>
            </div>
          )}
        </section>

        <section className="admin-panel language-panel">
          <div className="panel-heading"><div><p className="eyebrow">Distribution</p><h2>By language</h2></div></div>
          {langVol.length === 0 ? (
            <div style={{ padding: '48px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No conversations recorded yet.</div>
          ) : (
            <div className="donut-wrap">
              <div className="donut"><div><strong>{totals.total_conversations ?? 0}</strong><span>chats</span></div></div>
              <div className="legend">
                {langVol.map((l: any) => {
                  const pct = Math.round(((l.count || 0) / totalLang) * 100);
                  const label = l.language === "mr" ? "Marathi" : l.language === "hi" ? "Hindi" : "English";
                  const cls = l.language === "mr" ? "legend-mr" : l.language === "hi" ? "legend-hi" : "legend-en";
                  return <span key={l.language}><i className={cls} /> {label} <b>{pct}% ({l.count})</b></span>;
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      <div className="admin-grid-two">
        <section className="admin-panel table-panel">
          <div className="panel-heading"><div><p className="eyebrow">Attention needed</p><h2>Review queue</h2></div><Link href="/admin/review" className="text-btn">Open queue <ArrowUpRight size={14} /></Link></div>
          <div className="review-preview">
            {recentPending.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>All caught up! No pending items in review queue.</div>
            ) : (
              recentPending.map((item: any) => (
                <ReviewMini
                  key={item.id}
                  title={item.user_query ? item.user_query.slice(0, 42) + (item.user_query.length > 42 ? "…" : "") : "Flagged response"}
                  lang={item.language === "mr" ? "Marathi" : item.language === "hi" ? "Hindi" : "English"}
                  confidence={`${Math.round((item.final_confidence ?? 0) * 100)}%`}
                  time={item.created_at ? new Date(item.created_at).toLocaleDateString() : "Recent"}
                />
              ))
            )}
          </div>
        </section>

        <section className="admin-panel intent-panel">
          <div className="panel-heading"><div><p className="eyebrow">What farmers ask</p><h2>Top intents</h2></div></div>
          <div className="intent-bars">
            {topIntents.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No intent data recorded yet.</div>
            ) : (
              topIntents.slice(0, 5).map((t: any) => (
                <IntentBar
                  key={t.intent}
                  label={String(t.intent).replace(/_/g, " ")}
                  value={Math.round(((t.count || 0) / maxIntentCount) * 100)}
                  count={String(t.count)}
                />
              ))
            )}
          </div>
        </section>
      </div>
    </PageReveal>
  </AdminLayout>;
}

function AdminKpi({ label, value, change, icon: Icon, tone }: { label: string; value: string; change: string; icon: IconType; tone: string }) { return <section className="admin-kpi"><div className={cn("kpi-icon", tone)}><Icon size={18} /></div><span className="kpi-label">{label}</span><strong>{value}</strong><small className={tone === "red" ? "negative" : "positive"}><TrendingUp size={12} /> {change}</small></section>; }
function ReviewMini({ title, lang, confidence, time }: { title: string; lang: string; confidence: string; time: string }) { return <Link href="/admin/review" className="review-mini"><span className="review-mini-icon"><ShieldCheck size={15} /></span><span><strong>{title}</strong><small>{lang} <i /> {time}</small></span><span className="review-confidence">{confidence}<small>confidence</small></span><ChevronRight size={15} /></Link>; }
function IntentBar({ label, value, count }: { label: string; value: number; count: string }) { return <div className="intent-row"><div><span style={{ textTransform: 'capitalize' }}>{label}</span><b>{count}</b></div><div className="intent-track"><span style={{ width: `${value}%` }} /></div></div>; }

function ReviewPage() {
  const [selected, setSelected] = useState(0);
  const [answer, setAnswer] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [langFilter, setLangFilter] = useState("all");
  const [queue, setQueue] = useState<any[]>([]);
  const [reviewImageUrl, setReviewImageUrl] = useState<string | null>(null);

  const loadQueue = () => {
    setLoading(true);
    getReviewQueue()
      .then(res => {
        const items = (res.queue || []).map((q: any) => {
          return {
            id: q.id,
            title: q.user_query ? q.user_query.slice(0, 34) + (q.user_query.length > 34 ? "…" : "") : "Flagged query",
            query: q.user_query || "-",
            response: q.bot_response || "-",
            confidence: Math.round((q.confidence_score ?? q.final_confidence ?? 0) * 100) + "%",
            langCode: q.language || "en",
            lang: q.language === "hi" ? "Hindi" : q.language === "mr" ? "Marathi" : "English",
            time: q.created_at ? new Date(q.created_at).toLocaleDateString() : "Recent",
            hasImage: Boolean(q.image_path && q.farmer_message_id),
            imageMessageId: q.farmer_message_id || null,
            cnnPrediction: q.cnn_prediction || null,
            farmerName: q.farmer_name || "Farmer",
            region: q.farmer_region || null,
          };
        });
        setQueue(items);
      })
      .catch(err => console.warn("Failed to load review queue:", err))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadQueue(); }, []);

  const filteredQueue = queue.filter(q => langFilter === "all" || q.langCode === langFilter);

  const handleAction = async (approved: boolean) => {
    if (selected >= filteredQueue.length) return;
    const currentItem = filteredQueue[selected];
    setSubmitting(true);
    try {
      await submitReviewAction(currentItem.id, answer || currentItem.response, approved);
      setQueue(prev => prev.filter(q => q.id !== currentItem.id));
      setAnswer("");
      if (selected > 0) setSelected(selected - 1);
    } catch (err) {
      console.error("Failed to submit review action:", err);
    } finally {
      setSubmitting(false);
    }
  };

  const item = filteredQueue[selected] || null;

  useEffect(() => {
    setReviewImageUrl(null);
    if (!item?.hasImage || !item?.imageMessageId) return;
    let active = true;
    let createdUrl: string | null = null;
    fetchImageUrl(item.imageMessageId).then((url) => {
      if (!active) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      createdUrl = url;
      setReviewImageUrl(url);
    });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [item?.imageMessageId, item?.hasImage]);

  return <AdminLayout title="Review queue" subtitle="Approve or refine low-confidence responses from live SQLite." pendingCount={queue.length} onRefresh={loadQueue} loading={loading}>
    <div className="review-layout">
      <section className="admin-panel queue-panel">
        <div className="queue-heading">
          <div><p className="eyebrow">{filteredQueue.length} pending items</p><h2>Needs expert review</h2></div>
          <select value={langFilter} onChange={e => { setLangFilter(e.target.value); setSelected(0); }} className="filter-btn" style={{ padding: '6px 10px' }}>
            <option value="all">All languages</option>
            <option value="mr">Marathi</option>
            <option value="hi">Hindi</option>
            <option value="en">English</option>
          </select>
        </div>
        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>Loading review queue…</div>
        ) : filteredQueue.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>All caught up! No items pending review.</div>
        ) : (
          filteredQueue.map((entry, index) => (
            <button key={entry.id} className={cn("queue-item", selected === index && "selected")} onClick={() => setSelected(index)}>
              <span className="queue-item-top">
                <span className="review-mini-icon">{entry.hasImage ? <Camera size={14} /> : <ShieldCheck size={15} />}</span>
                <small>{entry.lang}{entry.hasImage ? " · Photo" : ""}</small>
                <span className="queue-time">{entry.time}</span>
              </span>
              <strong>{entry.title}</strong>
              <span className="queue-item-bottom"><span className="low-confidence">{entry.confidence} confidence</span><ChevronRight size={15} /></span>
            </button>
          ))
        )}
      </section>
      <section className="admin-panel review-detail">
        {!item ? (
          <div style={{ padding: 48, textAlign: 'center', color: '#6b7280' }}>
            <Check size={32} style={{ color: green, marginBottom: 8 }} />
            <p>Select an item or check back when new low-confidence queries arrive.</p>
          </div>
        ) : (
          <>
            <div className="detail-heading">
              <div>
                <p className="eyebrow">Review item {selected + 1} of {filteredQueue.length} · {item.farmerName}{item.region ? ` (${item.region})` : ""}</p>
                <h2>{item.title}</h2>
              </div>
              <span className="flag-chip"><span /> Low confidence</span>
            </div>
            {item.hasImage && reviewImageUrl && (
              <div className="detail-block">
                <span className="detail-label">Uploaded crop photo {item.cnnPrediction ? `· Vision scan: ${String(item.cnnPrediction).replace(/_/g, " ")}` : ""}</span>
                <a href={reviewImageUrl} target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 10 }}>
                  <img
                    src={reviewImageUrl}
                    alt="Farmer uploaded crop"
                    style={{ maxHeight: 200, maxWidth: '100%', borderRadius: 10, border: '1px solid #dce5da', objectFit: 'cover' }}
                  />
                </a>
              </div>
            )}
            <div className="detail-block"><span className="detail-label">Original question · {item.lang}</span><p>{item.query}</p></div>
            <div className="detail-block system-response"><span className="detail-label">System response</span><p>{item.response}</p><span className="detail-confidence"><ShieldCheck size={14} /> {item.confidence} confidence</span></div>
            <label className="correction-label"><span className="detail-label">Expert correction</span><textarea value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder="Write a clearer, verified response for the farmer…" rows={6} /></label>
            <div className="detail-actions">
              <button className="reject-btn" disabled={submitting} onClick={() => handleAction(false)}><X size={15} /> Reject</button>
              <button className="approve-btn" disabled={submitting} onClick={() => handleAction(true)}><Check size={15} /> Approve & submit</button>
            </div>
          </>
        )}
      </section>
    </div>
  </AdminLayout>;
}

function AnalyticsPage() {
  const [metrics, setMetrics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [langFilter, setLangFilter] = useState("all");
  const [regionFilter, setRegionFilter] = useState("all");
  const [search, setSearch] = useState("");

  const load = () => {
    setLoading(true);
    getAdminMetrics().then(res => setMetrics(res.metrics)).catch(() => {}).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const faqs: any[] = metrics?.faqsByRegionAndLanguage || [];
  const regions = Array.from(new Set(faqs.map(f => f.region || "Maharashtra (General)")));

  const filtered = faqs.filter(row => {
    if (langFilter !== "all" && row.language !== langFilter) return false;
    if (regionFilter !== "all" && (row.region || "Maharashtra (General)") !== regionFilter) return false;
    if (search.trim() && !(row.question || "").toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const handleExport = async () => {
    try {
      const blob = await exportRetrainingDataset();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "grape-master-retraining.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error("Export failed:", e);
    }
  };

  const topIntent = metrics?.topIntents?.[0];
  const byLang: any[] = metrics?.accuracyMetrics?.byLanguage || [];
  const bestLang = byLang.length > 0 ? [...byLang].sort((a, b) => (b.avg_confidence || 0) - (a.avg_confidence || 0))[0] : null;

  return <AdminLayout title="FAQ analytics" subtitle="Real farmer questions and confidence breakdown from SQLite." pendingCount={metrics?.pendingReviewCount ?? 0} onRefresh={load} loading={loading}>
    <PageReveal className="admin-page">
      <div className="analytics-toolbar">
        <div className="analytics-filters">
          <select value={langFilter} onChange={e => setLangFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #e5e7eb', background: '#fff' }}>
            <option value="all">All languages</option>
            <option value="mr">Marathi</option>
            <option value="hi">Hindi</option>
            <option value="en">English</option>
          </select>
          <select value={regionFilter} onChange={e => setRegionFilter(e.target.value)} style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #e5e7eb', background: '#fff' }}>
            <option value="all">All regions</option>
            {regions.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <button className="export-btn" onClick={handleExport}><Download size={15} /> Export dataset</button>
      </div>
      <div className="analytics-cards">
        <AdminKpi label="Unique questions" value={loading && !metrics ? "…" : String(faqs.length)} change="From live conversations" icon={CircleHelp} tone="green" />
        <AdminKpi label="Top intent" value={topIntent ? String(topIntent.intent).replace(/_/g, " ") : "—"} change={topIntent ? `${topIntent.count} queries` : "No data"} icon={FlaskConical} tone="amber" />
        <AdminKpi label="Best language" value={bestLang ? bestLang.language.toUpperCase() : "—"} change={bestLang ? `${bestLang.avg_confidence}% avg. confidence` : "No data"} icon={MessageCircle} tone="blue" />
      </div>
      <section className="admin-panel faq-table-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Live FAQ Logs</p><h2>Top questions ({filtered.length})</h2></div>
          <div className="table-search"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search questions" /></div>
        </div>
        {filtered.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No FAQ records match the current filter.</div>
        ) : (
          <table>
            <thead><tr><th>Question</th><th>Intent</th><th>Language</th><th>Region</th><th>Asked</th><th>Avg. confidence</th></tr></thead>
            <tbody>
              {filtered.map((row, idx) => (
                <tr key={idx}>
                  <td><strong>{row.question}</strong></td>
                  <td><span className="intent-chip">{row.intent || "general"}</span></td>
                  <td>{row.language === "mr" ? "Marathi" : row.language === "hi" ? "Hindi" : "English"}</td>
                  <td>{row.region || "Maharashtra"}</td>
                  <td>{row.asked}</td>
                  <td><span className="table-confidence">{row.avg_confidence ? `${row.avg_confidence}%` : "—"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </PageReveal>
  </AdminLayout>;
}

function FarmersPage() {
  const [farmers, setFarmers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  const load = () => {
    setLoading(true);
    getAdminFarmers().then(res => setFarmers(res.farmers || [])).catch(() => {}).finally(() => setLoading(false));
  };
  useEffect(() => { load(); }, []);

  const filtered = farmers.filter(f => {
    const q = search.toLowerCase();
    return !q || (f.name || "").toLowerCase().includes(q) || (f.email || "").toLowerCase().includes(q) || (f.region || "").toLowerCase().includes(q);
  });

  return <AdminLayout title="Farmers" subtitle="Registered farmers from live SQLite database." onRefresh={load} loading={loading}>
    <PageReveal className="admin-page">
      <section className="admin-panel faq-table-panel">
        <div className="panel-heading">
          <div><p className="eyebrow">Farmer Registry</p><h2>{filtered.length} registered farmers</h2></div>
          <div className="table-search"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, region…" /></div>
        </div>
        {loading ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>Loading farmer registry…</div>
        ) : filtered.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No farmers found.</div>
        ) : (
          <table>
            <thead><tr><th>Name</th><th>Email</th><th>Region</th><th>Language</th><th>Variety</th><th>Chats</th><th>Messages</th><th>Last Active</th></tr></thead>
            <tbody>
              {filtered.map((f, idx) => (
                <tr key={f.id || idx}>
                  <td><strong>{f.name || "—"}</strong></td>
                  <td>{f.email || "—"}</td>
                  <td>{f.region || "—"}</td>
                  <td><span className="intent-chip">{f.preferred_language || "en"}</span></td>
                  <td>{f.variety || "—"}</td>
                  <td>{f.conversation_count ?? 0}</td>
                  <td>{f.message_count ?? 0}</td>
                  <td>{f.last_active ? new Date(f.last_active).toLocaleDateString() : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </PageReveal>
  </AdminLayout>;
}
function LoginRoute() { return <AuthPage mode="login" />; }
function RegisterRoute() { return <AuthPage mode="register" />; }
function ChatRoute({ params }: { params: { id: string } }) { return <ChatPage id={params.id} />; }
function NewChatRoute() { return <ChatPage id="new" />; }

// Maps Firebase error codes to friendly messages
function friendlyFirebaseError(code: string): string {
  const map: Record<string, string> = {
    'auth/email-already-in-use': 'This email is already registered. Try signing in instead.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/weak-password': 'Password must be at least 6 characters.',
    'auth/user-not-found': 'No account found with this email. Please register first.',
    'auth/wrong-password': 'Incorrect password. Please try again.',
    'auth/invalid-credential': 'Incorrect email or password. Please try again.',
    'auth/too-many-requests': 'Too many failed attempts. Please wait a moment and try again.',
    'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
    'auth/network-request-failed': 'Network error. Please check your internet connection.',
  };
  return map[code] || `Sign-in error (${code}). Please try again.`;
}

function AdminLogin() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [, navigate] = useLocation();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch(import.meta.env.VITE_API_URL + "/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), password })
      }).then(r => r.json());
      if (res.success) {
        localStorage.setItem("token", res.token);
        localStorage.setItem("user", JSON.stringify({ ...res.admin, type: 'admin' }));
        navigate("/admin");
      } else {
        setError(res.error || "Login failed");
      }
    } catch (err) {
      setError("Network error — please make sure backend server is running on port 5000");
    }
    setLoading(false);
  };

  return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px', background: '#f7f8f2' }}>
    <div className="auth-form-wrap" style={{ maxWidth: '420px', width: '100%', margin: '0 auto', padding: '32px 28px', background: '#ffffff', borderRadius: '16px', boxShadow: '0 8px 30px rgba(0,0,0,0.06)', border: '1px solid #e6ece3' }}>
      <div className="auth-heading">
        <span className="auth-heading-icon" style={{ background: '#e7f0eb', color: '#176b4d' }}><ShieldCheck size={20} /></span>
        <h2>Admin Portal</h2>
        <p>Viticulture agronomy review & model telemetry workspace.</p>
      </div>

      <form onSubmit={submit} className="auth-form">
        <label>Work Email<input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="Enter admin email" autoComplete="email" /></label>
        <label>Password<input required type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter password" autoComplete="current-password" /></label>
        {error && <p className="form-error">{error}</p>}
        <button className="primary-btn auth-submit" disabled={loading} style={{ background: '#176b4d' }}>{loading ? <span className="spinner" /> : "Sign in to Admin Dashboard"}</button>
      </form>

      <Link href="/home" className="text-btn" style={{ marginTop: '16px', justifyContent: 'center' }}><ArrowLeft size={14} /> Back to farmer view</Link>
    </div>
  </div>;
}

function App() {
  const [lang, setLangState] = useState<LangCode>(() => {
    const saved = localStorage.getItem("preferredLanguage");
    if (saved === "hi" || saved === "mr" || saved === "en") return saved;
    try {
      const user = JSON.parse(localStorage.getItem("user") || "{}");
      if (user.preferredLanguage === "hi" || user.preferredLanguage === "mr" || user.preferredLanguage === "en") {
        return user.preferredLanguage;
      }
    } catch {}
    return "en";
  });
  const [translating, setTranslating] = useState(false);

  const setLang = (l: LangCode) => {
    setLangState(l);
    localStorage.setItem("preferredLanguage", l);
    document.documentElement.lang = l === "hi" ? "hi" : l === "mr" ? "mr" : "en";
  };

  const changeLanguage = async (l: LangCode, opts?: { conversationId?: string }) => {
    if (l === lang) return;
    setTranslating(true);
    setLang(l);
    try {
      if (localStorage.getItem("token")) {
        await updateLanguagePreference(l).catch(() => {});
        if (opts?.conversationId) {
          await updateConversationLanguage(opts.conversationId, l).catch(() => {});
        }
      }
    } finally {
      setTranslating(false);
    }
  };

  const t = (key: string) => translations[lang]?.[key] || translations.en[key] || key;

  useEffect(() => {
    document.documentElement.lang = lang === "hi" ? "hi" : lang === "mr" ? "mr" : "en";
  }, [lang]);

  return (
    <LanguageContext.Provider value={{ lang, setLang, changeLanguage, t, translating }}>
      <Switch>
        <Route path="/" component={SplashPage} />
        <Route path="/auth/login" component={LoginRoute} />
        <Route path="/auth/register" component={RegisterRoute} />
        <Route path="/admin/login" component={AdminLogin} />
        <Route path="/home/chat/new" component={NewChatRoute} />
        <Route path="/home/chat/:id" component={ChatRoute} />
        <Route path="/home/profile" component={ProfilePage} />
        <Route path="/home" component={HomePage} />
        <Route path="/admin/review" component={ReviewPage} />
        <Route path="/admin/analytics" component={AnalyticsPage} />
        <Route path="/admin/farmers" component={FarmersPage} />
        <Route path="/admin" component={AdminOverview} />
        <Route component={SplashPage} />
      </Switch>
    </LanguageContext.Provider>
  );
}
export default App;
// Keep this symbol in the bundle so the design system can be tuned from one place.
void green;
