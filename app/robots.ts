import type {MetadataRoute} from 'next';
// Code 7 and explicit indexing review are separate future gates; never index Phase 1.
export default function robots():MetadataRoute.Robots{return {rules:{userAgent:'*',disallow:'/'}};}
