import Link from "next/link";
import { CardCarousel } from "@/components/card-carousel";
import { ProjectCard } from "@/components/project-card";
import { SectionHeading } from "@/components/section-heading";
import { ArrowRightIcon, ArrowUpRightIcon } from "@/components/icons";
import { getFeaturedProjects, siteProfile } from "@/lib/content";
import { getTranslatedProject, getTranslatedUi } from "@/lib/i18n";
import { localizePath } from "@/lib/i18n-core.mjs";
import { getServices } from "@/lib/services";
import { getSkillGroups } from "@/lib/skills";
import { getPublicQualifications } from "@/lib/qualifications";
import { getImpactHighlights, getEvidenceTotals } from "@/lib/impact";
import { getNowFocus } from "@/lib/now";
import { getPublicIdentity } from "@/lib/public-identity";
import { getPublicAvailability } from "@/lib/availability";
import { getPublicTestimonials } from "@/lib/testimonials";
import { getPublicWriting } from "@/lib/writing";

type Locale="en"|"fa"|"ps";
type Props={locale?:Locale};
const copy={
  en:{
    kicker:"SOFTWARE ENGINEER / PRODUCT BUILDER",
    greeting:"Building things that make sense.",
    homeNote:"Independent products, documented engineering and accessible interfaces.",
    workTitle:"Selected work.",
    workCopy:"A few products, with the technical decisions behind them. Select one to explore the full case study.",
    more:"Browse every project",
    featured:"FEATURED PROJECT",
    otherWork:"More projects",
    expertise:"What I work on.",
    expertiseCopy:"Practical areas of engineering, supported by the product work shown above.",
    seeProject:"Related case",
    tools:"Tools used",
    about:"A little about me.",
    aboutLabel:"THE PERSON BEHIND THE CODE",
    aboutNote:"Independent product work is not presented as company employment or client delivery.",
    ways:"How I build",
    practice:"Understand the problem",
    structure:"Design the workflow",
    delivery:"Build and improve",
    stack:"Technologies in the projects",
    education:"Education & credentials",
    proof:"Work you can inspect.",
    proofCopy:"Evidence from reviewed project cases and public source links, not made-up clients, revenue or adoption metrics.",
    documented:"Detailed case studies",
    repos:"Linked repositories",
    domains:"Product domains",
    focus:"Engineering themes",
    proofLink:"Explore source",
    now:"Themes in the current project snapshot",
    nowNote:"A reviewed project snapshot, not a live activity feed or a promise about today's work.",
    feedback:"Verified feedback",
    writing:"Technical writing",
    contact:"Let's connect.",
    contactCopy:"Interested in discussing software, engineering work or a project? Start with an approved public channel.",
    availabilityUnconfirmed:"Current availability has not been publicly confirmed.",
    availabilityOpen:"Open to opportunities — owner-reviewed status.",
    availabilitySelective:"Considering selected opportunities — owner-reviewed status.",
    availabilityUnavailable:"Not currently accepting new opportunities — owner-reviewed status.",
    getInTouch:"Contact & collaboration",
    source:"GitHub source",
    projectDisclaimer:"Project case studies describe independent development; they do not imply public product launch.",
    swipe:"Swipe to browse",
  },
  fa:{
    kicker:"انجینر نرم‌افزار / سازنده محصولات",
    greeting:"ساختن ابزارهای مفید و روشن.",
    homeNote:"محصولات مستقل، کار فنی مستند و رابط‌های قابل استفاده.",
    workTitle:"پروژه‌های برگزیده.",
    workCopy:"چند محصول با جزئیات فنی آن‌ها؛ برای معلومات بیشتر مطالعه موردی را باز کنید.",
    more:"همه پروژه‌ها",
    featured:"پروژه ویژه",
    otherWork:"پروژه‌های بیشتر",
    expertise:"زمینه‌های کاری من.",
    expertiseCopy:"توانایی‌های فنی برگرفته از پروژه‌های مستند.",
    seeProject:"مطالعه موردی",
    tools:"ابزارها",
    about:"درباره من.",
    aboutLabel:"پشت این کُدها",
    aboutNote:"پروژه‌های مستقل به‌عنوان استخدام رسمی یا کار مشتری معرفی نمی‌شوند.",
    ways:"روش کاری",
    practice:"شناخت مسئله",
    structure:"طراحی جریان کار",
    delivery:"ساخت و بهبود",
    stack:"فناوری‌های استفاده‌شده",
    education:"تحصیلات و مدارک",
    proof:"نمونه‌های قابل بررسی.",
    proofCopy:"شواهد پروژه‌ها و لینک‌های کُد؛ نه ادعای مشتری یا درآمد.",
    documented:"مطالعات موردی",
    repos:"مخزن‌های کُد",
    domains:"حوزه‌های محصول",
    focus:"موضوعات فنی",
    proofLink:"دیدن کُد",
    now:"موضوعات پروژه‌های در حال توسعه",
    nowNote:"این بخش خلاصه بررسی منابع است، نه فعالیت زنده.",
    feedback:"نظرهای تأییدشده",
    writing:"مقاله‌های فنی",
    contact:"در تماس باشیم.",
    contactCopy:"برای گفتگو درباره پروژه و کار نرم‌افزاری از راه‌های ارتباطی تأییدشده استفاده کنید.",
    availabilityUnconfirmed:"وضعیت فعلی همکاری هنوز به‌طور عمومی تأیید نشده است.",
    availabilityOpen:"آماده فرصت‌ها — وضعیت بررسی‌شده.",
    availabilitySelective:"بررسی فرصت‌های منتخب — وضعیت بررسی‌شده.",
    availabilityUnavailable:"فعلاً فرصت جدید پذیرفته نمی‌شود — وضعیت بررسی‌شده.",
    getInTouch:"ارتباط و همکاری",
    source:"کُد گیت‌هاب",
    projectDisclaimer:"مطالعات موردی درباره پروژه‌های مستقل هستند و به‌معنای انتشار عمومی محصول نیستند.",
    swipe:"برای مرور بکشید",
  },
  ps:{
    kicker:"د سافټویر انجنیر / د محصول جوړوونکی",
    greeting:"ګټور او روښانه سافټویر جوړول.",
    homeNote:"خپلواکې پروژې، مستند تخنیکي کار او اسانه انترفېسونه.",
    workTitle:"غوره پروژې.",
    workCopy:"د پروژو او تخنیکي پریکړو لنډه پېژندنه؛ بشپړ معلومات په ځانګړې پاڼه کې وګورئ.",
    more:"ټولې پروژې",
    featured:"ځانګړې پروژه",
    otherWork:"نورې پروژې",
    expertise:"زما د کار برخې.",
    expertiseCopy:"هغه تخنیکي برخې چې په مستندو پروژو کې کارول شوې دي.",
    seeProject:"د پروژې جزییات",
    tools:"کارول شوې وسیلې",
    about:"زما په اړه.",
    aboutLabel:"د کوډ تر شا",
    aboutNote:"خپلواکې پروژې د رسمي دندې یا پیرودونکي کار په توګه نه ښودل کېږي.",
    ways:"د کار لاره",
    practice:"د ستونزې پېژندل",
    structure:"د کاري بهیر طرحه",
    delivery:"جوړول او ښه کول",
    stack:"کارول شوې ټکنالوژۍ",
    education:"زده کړې او اسناد",
    proof:"د کتلو وړ کار.",
    proofCopy:"د پروژو او سرچینې کوډ شواهد؛ نه د عاید یا مراجعینو ناتایید شوې ادعاوې.",
    documented:"د پروژو معلومات",
    repos:"د کوډ زېرمې",
    domains:"د محصول برخې",
    focus:"تخنیکي موضوعات",
    proofLink:"سرچینه وګورئ",
    now:"د پروژو اوسنۍ موضوعګانې",
    nowNote:"دا د سرچینو ارزول شوې لنډیز دی، نه ژوندی فعالیت.",
    feedback:"تایید شوې سپارښتنې",
    writing:"تخنیکي لیکنې",
    contact:"اړیکه ونیسئ.",
    contactCopy:"د سافټویر او پروژو په اړه د خبرو لپاره تایید شوې اړیکې وکاروئ.",
    availabilityUnconfirmed:"اوسنۍ کاري موجودیت لا په عام ډول نه دی تایید شوی.",
    availabilityOpen:"فرصتونو ته چمتو — تایید شوی حالت.",
    availabilitySelective:"ټاکلي فرصتونه ارزول کېږي — تایید شوی حالت.",
    availabilityUnavailable:"اوس نوي فرصتونه نه منل کېږي — تایید شوی حالت.",
    getInTouch:"اړیکه او همکاري",
    source:"ګیټ هب سرچینه",
    projectDisclaimer:"دا د خپلواکو پروژو معلومات دي؛ د محصول عامه خپرېدل نه ثابتوي.",
    swipe:"د کتلو لپاره وښوئ",
  }
} as const;

const skillTitles:Record<string,string>={
  frontend:"Frontend", mobile:"Mobile", backend:"Backend & APIs", database:"Data",
  language:"TypeScript", delivery:"Delivery"
};

/** One curated public landing page, shared by English and reviewed RTL locale routes.
 * Deep project/case, long-form article and owner tools remain accessible but are
 * not duplicated as top-level marketing pages in the navigation. */
export function PortfolioLanding({locale="en"}:Props){
  const u=locale==="en"?null:getTranslatedUi(locale);
  const c=copy[locale];
  const path=(p:string)=>localizePath(locale,p);
  const projects=getFeaturedProjects().map(p=>locale==="en"?p:getTranslatedProject(locale,p));
  const [featured,...others]=projects;
  const services=getServices(locale,"full");
  const skills=getSkillGroups().filter(group=>group.evidence==="project");
  const evidence=getEvidenceTotals();
  const highlights=getImpactHighlights(locale,"preview");
  const focus=getNowFocus(locale).slice(0,3);
  const identity=getPublicIdentity();
  const availability=getPublicAvailability();
  const qualifications=getPublicQualifications();
  const testimonials=getPublicTestimonials(locale);
  const writing=locale==="en"?getPublicWriting():[];
  const availabilityCopy=availability?.status==="open"?c.availabilityOpen:
    availability?.status==="selective"?c.availabilitySelective:
    availability?.status==="unavailable"?c.availabilityUnavailable:c.availabilityUnconfirmed;
  const aboutBio=locale==="en"?siteProfile.shortBio:u?.aboutBio??siteProfile.shortBio;
  return <main id="main" tabIndex={-1} className="portfolio-landing">
    <section id="home" className="landing-hero" aria-labelledby="hero-title">
      <div className="container landing-hero-grid">
        <div className="landing-hero-copy">
          <span className="landing-eyebrow"><span aria-hidden="true" className="landing-eyebrow-line"/> {locale==="en"?c.kicker:u?.heroEyebrow??c.kicker}</span>
          <h1 id="hero-title">Alisina <em>Sarwari.</em></h1>
          <p className="landing-hero-headline">{locale==="en"?siteProfile.headline:u?.heroHeadline??siteProfile.headline}</p>
          <p className="landing-hero-description">{locale==="en"?siteProfile.intro:u?.heroIntro??siteProfile.intro}</p>
          <div className="landing-hero-actions">
            <Link href="#selected-work" className="button button-primary">{u?.workCTA??"Explore my work"} <ArrowRightIcon width="17" height="17"/></Link>
            <Link href="#contact" className="button button-outline">{u?.contactCTA??"Get in touch"} <ArrowRightIcon width="17" height="17"/></Link>
          </div>
          <div className="landing-hero-meta"><span className="landing-meta-dot"/>{u?.heroLocation??"Based in Afghanistan"} <span aria-hidden="true">/</span> WEB · MOBILE · SYSTEMS</div>
        </div>
        <div className="landing-monogram" aria-label={u?.heroAlt??"Stylized AS software portfolio monogram"} role="img">
          <div className="landing-monogram-top"><span>AS / PORTFOLIO</span><span>01 — 26</span></div>
          <strong aria-hidden="true">A<span>S</span><i>✳</i></strong>
          <div className="landing-monogram-foot"><span>PRODUCT</span><span>DESIGN / CODE</span><span>ENGINEERING</span></div>
          <span className="landing-monogram-orbit" aria-hidden="true"/>
        </div>
      </div>
    </section>

    <section className="landing-work landing-section" id="selected-work" aria-labelledby="landing-work-heading">
      <div className="container">
        <div className="landing-section-heading">
          <div><span className="landing-eyebrow">01 / {u?.selectedLabel??"SELECTED WORK"}</span><h2 id="landing-work-heading">{locale==="en"?c.workTitle:u?.selectedTitle??c.workTitle}</h2></div>
          <p>{locale==="en"?c.workCopy:u?.selectedCopy??c.workCopy}</p>
        </div>
        {featured && <div className="landing-featured">
          <div className="landing-featured-label"><span className="landing-meta-dot"/>{c.featured}</div>
          <ProjectCard project={featured} index={0} locale={locale} detailHref={path("/projects/"+featured.slug)}/>
        </div>}
        <div className="landing-rail-heading"><h3>{c.otherWork}</h3><span>{c.swipe} <span aria-hidden="true">↔</span></span></div>
        <CardCarousel label={c.otherWork} className="landing-project-carousel" items={others.map((project,i)=>
          <ProjectCard key={project.slug} project={project} index={i+1} locale={locale} detailHref={path("/projects/"+project.slug)}/>
        )}/>
        <div className="landing-work-foot"><p>{u?.sourceNote??c.projectDisclaimer}</p><Link href={path("/projects")} className="landing-text-link">{u?.allProjects??c.more} <ArrowRightIcon width="17" height="17"/></Link></div>
      </div>
    </section>

    <section className="landing-expertise landing-section" id="expertise" aria-labelledby="landing-expertise-heading">
      <div className="container">
        <div className="landing-section-heading">
          <div><span className="landing-eyebrow">02 / {u?.services??"EXPERTISE"}</span><h2 id="landing-expertise-heading">{c.expertise}</h2></div>
          <p>{c.expertiseCopy}</p>
        </div>
        <CardCarousel label={u?.services??c.expertise} className="landing-service-carousel" items={services.map((service,i)=>
          <article className="landing-small-card landing-service-card" key={service.id}>
            <span className="landing-card-index">{String(i+1).padStart(2,"0")} / {String(services.length).padStart(2,"0")}</span>
            <h3>{service.title}</h3><p>{service.summary}</p>
            <div className="landing-tagline">{service.technologies.slice(0,3).map(tech=><span key={tech} dir="ltr">{tech}</span>)}</div>
            {service.examples[0] && <Link href={path("/projects/"+service.examples[0].slug)} className="landing-card-link">{c.seeProject} <ArrowUpRightIcon width="15" height="15"/></Link>}
          </article>
        )}/>
        <div className="landing-stack" id="skills">
          <h3>{c.stack}</h3>
          <div className="landing-stack-list">{skills.flatMap(group=>group.technologies).filter((tech,index,array)=>array.indexOf(tech)===index).map(tech=><span key={tech} dir="ltr">{tech}</span>)}</div>
          <span className="landing-stack-caption">{skills.map(group=>skillTitles[group.id]).join(" / ")}</span>
        </div>
      </div>
    </section>

    <section className="landing-about landing-section" id="about" aria-labelledby="landing-about-heading">
      <div className="container landing-about-grid">
        <div className="landing-about-mark" aria-hidden="true"><span>AS</span><small>BUILD · IMPROVE</small></div>
        <div className="landing-about-copy">
          <span className="landing-eyebrow">03 / {c.aboutLabel}</span>
          <h2 id="landing-about-heading">{c.about}</h2>
          <p className="landing-about-lead">{aboutBio}</p>
          <p className="landing-about-honesty">{c.aboutNote}</p>
          {qualifications.education.length>0 && <div className="landing-credentials">
            <strong>{c.education}</strong>
            {qualifications.education.map(record=><span key={record.id}>{record.title} — {record.institution}</span>)}
          </div>}
          {qualifications.certifications.length>0 && <div className="landing-credentials">
            <strong>{c.education}</strong>
            {qualifications.certifications.map(record=><span key={record.id}>{record.title} — {record.issuer}</span>)}
          </div>}
          <div className="landing-method">
            <span className="landing-method-label">{c.ways}</span>
            {[c.practice,c.structure,c.delivery].map((name,i)=><span key={name}><b>0{i+1}</b> {name}</span>)}
          </div>
        </div>
      </div>
    </section>

    <section className="landing-proof landing-section" id="proof" aria-labelledby="landing-proof-heading">
      <div className="container">
        <div className="landing-section-heading">
          <div><span className="landing-eyebrow">04 / {u?.impact??"EVIDENCE"}</span><h2 id="landing-proof-heading">{c.proof}</h2></div>
          <p>{c.proofCopy}</p>
        </div>
        <div className="landing-stat-strip" aria-label={c.proof}>
          <div><strong>{evidence.cases.toString().padStart(2,"0")}</strong><span>{c.documented}</span></div>
          <div><strong>{evidence.repositories.toString().padStart(2,"0")}</strong><span>{c.repos}</span></div>
          <div><strong>{evidence.domains.toString().padStart(2,"0")}</strong><span>{c.domains}</span></div>
        </div>
        {highlights.length>0 && <>
          <h3 className="landing-subheading">{c.focus}</h3>
          <CardCarousel label={c.focus} className="landing-proof-carousel" items={highlights.map((item,i)=>
            <article className="landing-small-card landing-proof-card" key={item.id}>
              <span className="landing-card-index">0{i+1} / {c.proof}</span>
              <h4>{item.title}</h4><p>{item.summary}</p>
              {item.examples[0] && <Link href={path("/projects/"+item.examples[0].slug)} className="landing-card-link">{c.proofLink} <ArrowUpRightIcon width="15" height="15"/></Link>}
            </article>)}/>
        </>}
        {focus.length>0 && <div className="landing-now" id="now">
          <strong>{c.now}</strong><p>{c.nowNote}</p>
          <div className="landing-now-list">{focus.map(item=><span key={item.id}>{item.title}</span>)}</div>
        </div>}
        {testimonials.length>0 && <div className="landing-recommendations" id="testimonials">
          <h3 className="landing-subheading">{c.feedback}</h3>
          <CardCarousel label={c.feedback} items={testimonials.slice(0,4).map(item=>
            <figure className="landing-small-card" key={item.id}><blockquote>{item.quote}</blockquote><figcaption>{item.name} · {item.role}</figcaption></figure>
          )}/>
        </div>}
      </div>
    </section>

    {writing.length>1 && <section id="writing" className="landing-writing landing-section" aria-labelledby="landing-writing-heading"><div className="container">
      <div className="landing-section-heading"><div><span className="landing-eyebrow">05 / {c.writing}</span><h2 id="landing-writing-heading">{c.writing}</h2></div></div>
      <CardCarousel label={c.writing} items={writing.slice(0,4).map(article=>
        <article className="landing-small-card" key={article.slug}><span className="landing-card-index">{article.category}</span><h3>{article.title}</h3><p>{article.excerpt}</p><Link href={"/writing/"+article.slug} className="landing-card-link">{u?.writing??"Read article"} <ArrowRightIcon width="16" height="16"/></Link></article>
      )}/>
    </div></section>}

    <section className="landing-contact landing-section" id="contact" aria-labelledby="landing-contact-heading">
      <div className="container landing-contact-grid">
        <div><span className="landing-eyebrow">05 / {u?.contact??"CONTACT"}</span><h2 id="landing-contact-heading">{c.contact}</h2><p>{c.contactCopy}</p><span className="landing-availability"><span className="landing-meta-dot"/>{availabilityCopy}</span></div>
        <div className="landing-contact-actions">
          <Link href={path("/contact")} className="button button-primary">{c.getInTouch}<ArrowRightIcon width="17" height="17"/></Link>
          {identity.github && <a className="landing-contact-link" href={identity.github} target="_blank" rel="noopener noreferrer">{c.source}<ArrowUpRightIcon width="16" height="16"/></a>}
          {identity.linkedIn && <a className="landing-contact-link" href={identity.linkedIn} target="_blank" rel="noopener noreferrer">LinkedIn <ArrowUpRightIcon width="16" height="16"/></a>}
          {identity.email && <a className="landing-contact-link" href={"mailto:"+identity.email}>{u?.email??"Email"} <ArrowUpRightIcon width="16" height="16"/></a>}
          {identity.resume && <a className="landing-contact-link" href={identity.resume} target="_blank" rel="noopener noreferrer">{u?.resume??"Résumé"} <ArrowUpRightIcon width="16" height="16"/></a>}
        </div>
      </div>
    </section>
  </main>;
}
