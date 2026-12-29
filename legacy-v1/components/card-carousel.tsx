"use client";

import { useRef, useState, type ReactNode } from "react";

type Props={
  items: ReactNode[];
  label: string;
  className?: string;
  id?: string;
};

/** Grid on desktop; an accessible touch-scroll carousel on mobile. */
export function CardCarousel({items,label,className="",id}:Props) {
  const track=useRef<HTMLDivElement>(null);
  const [index,setIndex]=useState(0);
  function move(direction:number) {
    const element=track.current;
    if(!element)return;
    const next=Math.max(0,Math.min(items.length-1,index+direction));
    const child=element.children.item(next) as HTMLElement|null;
    if(!child)return;
    const reduce=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollTo({left:child.offsetLeft-element.offsetLeft,behavior:reduce?"instant":"smooth"});
    setIndex(next);
  }
  function sync() {
    const element=track.current;
    if(!element)return;
    const children=Array.from(element.children) as HTMLElement[];
    if(!children.length)return;
    const pos=element.scrollLeft;
    let closest=0,best=Infinity;
    children.forEach((child,i)=>{
      const delta=Math.abs(child.offsetLeft-element.offsetLeft-pos);
      if(delta<best){best=delta;closest=i;}
    });
    setIndex(closest);
  }
  if(!items.length)return null;
  return <div id={id} className={"portfolio-carousel "+className} aria-label={label}>
    <div className="portfolio-carousel-controls">
      <span className="portfolio-carousel-hint">Swipe to explore</span>
      <span className="portfolio-carousel-count" aria-live="polite">{String(index+1).padStart(2,"0")} / {String(items.length).padStart(2,"0")}</span>
      <button type="button" aria-label={"Previous "+label.toLowerCase()} onClick={()=>move(-1)} disabled={index===0}>‹</button>
      <button type="button" aria-label={"Next "+label.toLowerCase()} onClick={()=>move(1)} disabled={index===items.length-1}>›</button>
    </div>
    <div className="portfolio-rail" ref={track} onScroll={sync} tabIndex={0} role="region" aria-label={label}>
      {items.map((node,i)=><div className="portfolio-rail-item" key={i}>{node}</div>)}
    </div>
  </div>;
}
