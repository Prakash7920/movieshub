"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark, Compass, History, Home, Plus, Search, Settings2,
  Clapperboard, UserRound, Radio, Menu,
} from "lucide-react";

const primaryLinks = [
  { href: "/", label: "Home", icon: Home },
  { href: "/shorts", label: "Shorts", icon: Clapperboard },
  { href: "/subscriptions", label: "Subscriptions", icon: Radio },
];
const libraryLinks = [
  { href: "/history", label: "History", icon: History },
  { href: "/watch-later", label: "Watch later", icon: Bookmark },
  { href: "/account/settings", label: "Settings", icon: Settings2 },
];

function NavLink({ href, label, icon: Icon, active }: {
  href: string; label: string; icon: typeof Home; active: boolean;
}) {
  return (
    <Link href={href} aria-current={active ? "page" : undefined}
      className={`nav-link ${active ? "nav-link-active" : ""}`}>
      <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
}

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname.startsWith("/auth");

  return (
    <div className="platform-root">
      <header className="topbar">
        <Link href="/" className="brand-lockup" aria-label="NexaFilm home">
          <span className="brand-mark">N</span>
          <span className="brand-name">NexaFilm</span>
          <span className="brand-divider" />
          <span className="brand-caption">VIDEO COMMUNITY</span>
        </Link>

        <form action="/search" className="top-search" role="search">
          <Search size={18} aria-hidden="true" />
          <input name="q" type="search" placeholder="Search videos, creators and channels" aria-label="Search videos, creators and channels" />
          <button type="submit" aria-label="Submit search"><Search size={17} /></button>
        </form>

        <div className="top-actions">
          <Link href="/studio" className="create-button"><Plus size={18} /> <span>Create</span></Link>
          <Link href="/auth/login" className="account-button"><UserRound size={18} /><span>Sign in</span></Link>
        </div>
      </header>

      {!isAuthPage && (
        <aside className="sidebar" aria-label="Main navigation">
          <div className="sidebar-group">
            <p className="sidebar-heading">Discover</p>
            {primaryLinks.map((item) => (
              <NavLink key={item.href} {...item} active={pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href))} />
            ))}
          </div>
          <div className="sidebar-separator" />
          <div className="sidebar-group">
            <p className="sidebar-heading">Your space</p>
            {libraryLinks.map((item) => (
              <NavLink key={item.href} {...item} active={pathname === item.href || pathname.startsWith(item.href + "/")} />
            ))}
          </div>
          <div className="sidebar-create">
            <div className="sidebar-create-icon"><Clapperboard size={19} /></div>
            <p className="sidebar-create-title">Your stories belong here.</p>
            <p className="sidebar-create-copy">Build a channel and share what you create.</p>
            <Link href="/studio">Open Creator Studio <span>→</span></Link>
          </div>
          <div className="sidebar-foot">A space to watch. A place to create.</div>
        </aside>
      )}

      <main className={isAuthPage ? "auth-main" : "platform-main"}>{children}</main>

      {!isAuthPage && (
        <nav className="mobile-dock" aria-label="Mobile navigation">
          <Link href="/" aria-label="Home"><Home size={20} /><span>Home</span></Link>
          <Link href="/shorts" aria-label="Shorts"><Clapperboard size={20} /><span>Shorts</span></Link>
          <Link href="/studio" aria-label="Create"><Plus size={23} /><span>Create</span></Link>
          <Link href="/subscriptions" aria-label="Subscriptions"><Radio size={20} /><span>Following</span></Link>
          <Link href="/account/settings" aria-label="Account"><UserRound size={20} /><span>Account</span></Link>
        </nav>
      )}
    </div>
  );
}
