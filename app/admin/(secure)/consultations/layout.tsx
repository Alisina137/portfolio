import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ConsultationTabs} from '@/components/phase4/consultation-admin';
import '@/styles/phase4-bookings.css';
export default async function Layout({children}:{children:React.ReactNode}){await requireOwnerPage();return <div className="stack"><ConsultationTabs/>{children}</div>}
