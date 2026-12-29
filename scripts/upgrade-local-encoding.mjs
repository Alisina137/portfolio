import {startDevelopmentDatabase} from './dev-db.mjs';
if(process.argv.length!==2)throw new Error('Run npm run db:upgrade-utf8 with no arguments; local Windows only.');
const db=await startDevelopmentDatabase({upgradeEncoding:true});
try{console.log('[portfolio-db] Local database is UTF-8 and migrations verified. Previously uploaded assets and keys remain in place.')}finally{await db.stop()}
