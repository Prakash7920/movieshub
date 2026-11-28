"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bookmark, History, Home, Plus, Search, Settings2,
  Clapperboard, UserRound, Radio,
} from "lucide-react";
import { useLanguage } from "@/components/providers/language-provider";

function NavLink({ href, label, icon: Icon, active }: {
  href: string; label: string; icon: typeof Home; active: boolean;
}) {
  return (
    <Link href={href} aria-label={label} aria-current={active ? "page" : undefined}
      className={`nav-link ${active ? "nav-link-active" : ""}`}>
      <Icon size={19} strokeWidth={1.8} aria-hidden="true" />
      <span>{label}</span>
    </Link>
  );
}

export function PlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { t } = useLanguage();
  const isAuthPage = pathname.startsWith("/auth");
  const primaryLinks = [
    { href: "/", label: t.home, icon: Home },
    { href: "/shorts", label: t.shorts, icon: Clapperboard },
    { href: "/following", label: t.following, icon: Radio },
  ];
  const libraryLinks = [
    { href: "/history", label: t.history, icon: History },
    { href: "/watch-later", label: t.watchLater, icon: Bookmark },
    { href: "/account/settings", label: t.settings, icon: Settings2 },
  ];

  return (
    <div className="platform-root">
      <header className="topbar">
        <Link href="/" className="brand-lockup" aria-label={`N NexaFilm ${t.brandDescriptor} home`}>
          <span className="brand-mark" aria-hidden="true">N</span>
          <span className="brand-name">NexaFilm</span>
          <span className="brand-divider" aria-hidden="true" />
          <span className="brand-caption">{t.brandDescriptor}</span>
        </Link>

        <form action="/search" method="get" className="top-search" role="search">
          <Search size={18} aria-hidden="true" />
          <input name="q" type="search" placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} />
          <button type="submit" aria-label={t.submitSearch}><Search size={17} aria-hidden="true" /></button>
        </form>

        <div className="top-actions">
          <Link href="/studio" className="create-button" aria-label={t.create}><Plus size={18} aria-hidden="true" /> <span>{t.create}</span></Link>
          <Link href="/auth/login" className="account-button" aria-label={t.signIn}><UserRound size={18} aria-hidden="true" /><span>{t.signIn}</span></Link>
        </div>
      </header>

      {!isAuthPage && (
        <aside className="sidebar" aria-label={t.mainNavigation}>
          <div className="sidebar-group">
            <p className="sidebar-heading">{t.discover}</p>
            {primaryLinks.map((item) => (
              <NavLink key={item.href} {...item} active={pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href))} />
            ))}
          </div>
          <div className="sidebar-separator" />
          <div className="sidebar-group">
            <p className="sidebar-heading">{t.yourSpace}</p>
            {libraryLinks.map((item) => (
              <NavLink key={item.href} {...item} active={pathname === item.href || pathname.startsWith(item.href + "/")} />
            ))}
          </div>
          <div className="sidebar-create">
            <div className="sidebar-create-icon"><Clapperboard size={19} aria-hidden="true" /></div>
            <p className="sidebar-create-title">{t.creatorStudioPrompt}</p>
            <p className="sidebar-create-copy">{t.creatorStudioDescription}</p>
            <Link href="/studio">{t.openCreatorStudio} <span aria-hidden="true">→</span></Link>
          </div>
          <div className="sidebar-foot">{t.sidebarFooter}</div>
        </aside>
      )}

      <main id="main-content" className={isAuthPage ? "auth-main" : "platform-main"}>{children}</main>

      {!isAuthPage && (
        <nav className="mobile-dock" aria-label={t.mobileNavigation}>
          <Link href="/" aria-label={t.home}><Home size={20} aria-hidden="true" /><span>{t.home}</span></Link>
          <Link href="/shorts" aria-label={t.shorts}><Clapperboard size={20} aria-hidden="true" /><span>{t.shorts}</span></Link>
          <Link href="/studio" aria-label={t.create}><Plus size={23} aria-hidden="true" /><span>{t.create}</span></Link>
          <Link href="/following" aria-label={t.following}><Radio size={20} aria-hidden="true" /><span>{t.following}</span></Link>
          <Link href="/account/settings" aria-label={t.yourAccount}><UserRound size={20} aria-hidden="true" /><span>{t.yourAccount}</span></Link>
        </nav>
      )}
    </div>
  );
}
