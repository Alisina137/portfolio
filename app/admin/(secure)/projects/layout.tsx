import {requireOwnerPage} from '@/lib/server/owner-auth';
import {ProjectToolsNav} from '@/components/phase3/project-tools';
import '@/styles/editorial.css';
export default async function ProjectsLayout({children}:{children:React.ReactNode}){
 await requireOwnerPage();
 return <div className="stack"><ProjectToolsNav/>{children}</div>;
}
