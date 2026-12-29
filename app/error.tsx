'use client';
export default function ErrorPage({reset}:{error:Error;reset:()=>void}){return <main className="standalone-state"><div className="panel state-panel" role="alert"><h1>Something went wrong</h1><p className="muted">Please try again.</p><button className="button primary" onClick={reset}>Try again</button></div></main>;}
