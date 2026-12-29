"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRightIcon } from "./icons";
import { ThemeToggle } from "./theme-toggle";
import { getUi, localeFromPath, localizePath } from "@/lib/i18n-client";
import { supportedPublicPath, stripLocale } from "@/lib/i18n-core.mjs";
import type { Locale } from "@/lib/i18n-core.mjs";

/** One-page primary navigation. Detailed cases and optional articles stay as deep links. */
const mainNavItems = [
  { key: "projects", label: "Work", hash: "#selected-work" },
  { key: "services", label: "Expertise", hash: "#expertise" },
  { key: "about", label: "About", hash: "#about" },
  { key: "impact", label: "Proof", hash: "#proof" },
  { key: "contact", label: "Contact", hash: "#contact" },
] as const;

export function SiteHeader({
  resumeHref,
  showWriting: _showWriting = false,
  availableLocales = ["en"],
}: { resumeHref?: string | null; showWriting?: boolean; availableLocales?: Locale[] }) {
  const pathname = usePathname();
  const locale = localeFromPath(pathname);
  const ui = locale === "en" ? null : getUi(locale);
  const navItems = mainNavItems.map(item => ({
    ...item,
    href: localizePath(locale, "/") + item.hash,
    label: ui ? ui[item.key] : item.label,
  }));
  const [scrolled, setScrolled] = useState(false);
  const [activeHash, setActiveHash] = useState("");
  useEffect(() => {
    const update = () => {
      setScrolled(window.scrollY > 10);
      setActiveHash(window.location.hash);
    };
    update();
    window.addEventListener("scroll", update, {passive:true});
    window.addEventListener("hashchange", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("hashchange", update);
    };
  }, []);
  function selectLocale(next: Locale) {
    if (next === locale) return;
    if (next === "en") document.cookie = "portfolio-language=en; path=/; SameSite=Lax; max-age=31536000";
    window.location.assign(localizePath(next, pathname) + window.location.search + window.location.hash);
  }
  const active = (hash: string) => (pathname === localizePath(locale,"/") && activeHash === hash);
  return <header className={"site-header portfolio-header" + (scrolled ? " site-header--scrolled" : "")}>
    <div className="container header-inner">
      <Link className="brand" href={localizePath(locale,"/")} aria-label={ui ? "Alisina — " + ui.home : "Alisina — homepage"}>
        <span className="brand-mark" aria-hidden="true">AS</span>
        <span className="brand-wordmark">Alisina<span className="brand-dot">.</span></span>
      </Link>
      <nav className="desktop-nav" aria-label={ui?.nav ?? "Portfolio sections"}>
        {navItems.map(item => <Link key={item.hash} href={item.href} className={"nav-link" + (active(item.hash) ? " nav-link--active" : "")} aria-current={active(item.hash) ? "location" : undefined}>{item.label}</Link>)}
      </nav>
      <div className="header-tools">
        <a className="header-github" href="https://github.com/Alisina137" target="_blank" rel="noopener noreferrer">
          GitHub <ArrowUpRightIcon width="15" height="15"/><span className="sr-only">({ui?.newTab ?? "opens in a new tab"})</span>
        </a>
        {resumeHref && <a className="header-resume" href={resumeHref} target="_blank" rel="noopener noreferrer">{ui?.resume ?? "Résumé"} <ArrowUpRightIcon width="14" height="14"/></a>}
        {availableLocales.length > 1 && supportedPublicPath(stripLocale(pathname)) && <label className="locale-selector">
          <span className="sr-only">{ui?.language ?? "Website language"}</span>
          <select value={locale} aria-label={ui?.language ?? "Website language"} onChange={event=>selectLocale(event.target.value as Locale)}>
            {availableLocales.map(lang=><option key={lang} value={lang}>{lang==="en"?"English":lang==="fa"?"دری":"پښتو"}</option>)}
          </select>
        </label>}
        <ThemeToggle />
      </div>
    </div>
    <nav className="portfolio-mobile-nav" aria-label={ui?.mobileNav ?? "Browse portfolio sections"}>
      <div className="portfolio-mobile-nav-track">
        {navItems.map(item=><Link key={item.hash} href={item.href} className={"portfolio-mobile-nav-link" + (active(item.hash)?" is-active":"")} aria-current={active(item.hash)?"location":undefined}>{item.label}</Link>)}
      </div>
    </nav>
  </header>;
}
