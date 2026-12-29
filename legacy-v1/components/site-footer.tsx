"use client";
import { usePathname } from "next/navigation";
import { getUi, localeFromPath, localizePath } from "@/lib/i18n-client";
import Link from "next/link";
import { ArrowUpRightIcon } from "./icons";

export function SiteFooter({github,linkedIn,email,resume,showWriting=false}:{
  github?:string|null;linkedIn?:string|null;email?:string|null;resume?:string|null;showWriting?:boolean
}) {
  const locale=localeFromPath(usePathname());
  const ui=locale==="en"?null:getUi(locale);
  const home=localizePath(locale,"/");
  return <footer className="site-footer portfolio-footer">
    <div className="container portfolio-footer-inner">
      <div className="portfolio-footer-brand"><strong>Alisina<span>.</span></strong><p>{ui?.footerTag ?? "Software engineered with care."}</p></div>
      <nav aria-label={ui?.footerNav ?? "Portfolio sections"} className="portfolio-footer-navigation">
        <Link href={home+"#selected-work"}>{ui?.projects ?? "Work"}</Link>
        <Link href={home+"#expertise"}>{ui?.services ?? "Expertise"}</Link>
        <Link href={home+"#about"}>{ui?.about ?? "About"}</Link>
        <Link href={home+"#proof"}>{ui?.impact ?? "Proof"}</Link>
        <Link href={home+"#contact"}>{ui?.contact ?? "Contact"}</Link>
        {showWriting && locale==="en" && <Link href={home+"#writing"}>{ui?.writing ?? "Writing"}</Link>}
      </nav>
      <div className="portfolio-footer-social">
        {github && <a href={github} target="_blank" rel="noopener noreferrer">GitHub <ArrowUpRightIcon width="14" height="14"/></a>}
        {linkedIn && <a href={linkedIn} target="_blank" rel="noopener noreferrer">LinkedIn <ArrowUpRightIcon width="14" height="14"/></a>}
        {email && <a href={"mailto:"+email}>{ui?.email ?? "Email"}</a>}
        {resume && <a href={resume} target="_blank" rel="noopener noreferrer">{ui?.resume ?? "Résumé"} <ArrowUpRightIcon width="14" height="14"/></a>}
      </div>
    </div>
    <div className="container portfolio-footer-bottom"><span>© {new Date().getFullYear()} Alisina Sarwari.</span><a href="#top">{ui?.backTop ?? "Back to top ↑"}</a></div>
  </footer>;
}
