// Sends one fixed test message to an explicitly approved recipient only.
const [flag,recipient]=process.argv.slice(2);
if(flag!=='--send-approved-test'||!recipient)throw Error('Usage: gmail-production-smoke.mjs --send-approved-test <approved-recipient>');
const {sendGmailProductionSmoke}=await import('../lib/server/phase4/communications.ts');
const result=await sendGmailProductionSmoke(recipient.trim().toLowerCase(),true);
console.log('Gmail provider outcome: '+result.state+'. Confirm actual inbox receipt separately.');
if(result.state!=='accepted')process.exitCode=1;
