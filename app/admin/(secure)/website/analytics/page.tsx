import {requireOwnerPage} from '@/lib/server/owner-auth';
import {AnalyticsView} from '@/components/phase5/analytics-admin';
import {defaultAnalyticsRange} from '@/lib/shared/phase5/analytics';
export default async function Page(){await requireOwnerPage();return <AnalyticsView initialRange={defaultAnalyticsRange()}/>;}
