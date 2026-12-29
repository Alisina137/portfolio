import 'server-only';
import {skillsDefinition,experienceDefinition,servicesDefinition} from './a';
import {cvDefinition,contactDefinition} from './b';
import {layoutDefinition,appearanceDefinition,seoDefinition,policiesDefinition} from './c';
import type {SectionDefinition} from './definition';
import type {SectionKind} from '@/lib/shared/phase2/sections';
const defs=[skillsDefinition,experienceDefinition,servicesDefinition,cvDefinition,contactDefinition,layoutDefinition,appearanceDefinition,seoDefinition,policiesDefinition];
/** Domain-specific schemas and handlers share only the common transaction boundary. */
export const sectionDefinitions=new Map<SectionKind,SectionDefinition<object,object>>(defs.map(d=>[d.kind,d as unknown as SectionDefinition<object,object>]));
