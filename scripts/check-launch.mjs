if(process.env.PORTFOLIO_RELEASE_APPROVED==='true'||process.env.PORTFOLIO_RUNTIME_ENV==='production')throw new Error('Local development verification cannot run as a production release. Explicit Code 7 required.');
console.log('Development-only guard: noindex, no live release, no production database target. Live launch gates remain separate.');
