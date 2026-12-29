#!/usr/bin/env python3
"""Reproduce the trace index from the immutable approved source package."""
import csv, hashlib, io, json, pathlib, re, sys, zipfile
from functools import lru_cache
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'docs/phase6-a-trace'; OUT.mkdir(exist_ok=True)
EXPECTED='8c00c688bf3ace0804b5eb94ec9d6383ad157b41ed3b213a43a7096da9a7922e'
pkg=pathlib.Path(sys.argv[1])
assert hashlib.sha256(pkg.read_bytes()).hexdigest()==EXPECTED, 'Not the approved Stage 10 source'
z=zipfile.ZipFile(pkg)
def table(name,n):
 f=next(f for f in z.namelist() if 'Stage10_'+name+'_Trace_' in f)
 rows=list(csv.DictReader(io.StringIO(z.read(f).decode('utf-8-sig'))))
 assert len(rows)==n,(name,len(rows))
 return rows
def ids(s,kind): return re.findall(kind+r'-[A-Z]*\d+',s)
def write(name,rows):
 with (OUT/(name+'.csv')).open('w',encoding='utf-8',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]),lineterminator="\n");w.writeheader();w.writerows(rows)
def digest(row): return hashlib.sha256(json.dumps(row,ensure_ascii=False,sort_keys=True).encode()).hexdigest()
pages=table('Destination',104);actions=table('Action',1369)
# Verified route/overlay context and specific component families. A context is never a claim every original control exists.
mapping={}
def map_(numbers, ui, handlers='', tests=''):
 for n in numbers:
  mapping[f'PAGE-{n:03}']=(ui.split(),handlers.split(),tests.split())
pub='components/core/public-shell.tsx components/core/public-home.tsx components/core/preferences.tsx'
map_([1],pub+' components/phase3/public-hero.tsx','app/api/public/home/route.ts','verify-phase3-b-browser.mjs')
map_([2],pub+' components/phase3/public-work.tsx','app/api/public/home/route.ts','verify-phase3-b-browser.mjs')
map_([3,4],'components/phase2/public-sections.tsx','app/api/public/home/route.ts','verify-phase2-a-browser.mjs verify-phase3-b-browser.mjs')
map_([5,17,18],'components/phase4/contact-form.tsx components/phase2/public-sections.tsx','app/api/public/contact/[[...path]]/route.ts','verify-phase4-b-browser.mjs')
map_([6,7],'components/phase3/public-case.tsx','app/api/public/media/[id]/[hash]/[[...variant]]/route.ts','verify-phase3-b-browser.mjs')
map_([8],'components/phase2/public-sections.tsx app/[locale]/cv/route.ts','app/api/public/cv/route.ts','verify-phase2-b-browser.mjs')
map_(range(9,17),'components/phase4/booking-client.tsx','app/api/public/consultations/[[...path]]/route.ts','verify-phase4-a-browser.mjs')
map_([19,20],'components/phase2/public-policies.tsx','app/api/public/home/route.ts','verify-website-browser.mjs')
map_([21],'components/phase5/consent-client.tsx','app/api/public/consent/route.ts','verify-phase5-a-browser.mjs')
map_([22],'app/not-found.tsx app/[locale]/not-found.tsx components/phase3/public-case.tsx','','verify-phase3-b-browser.mjs')
map_(range(23,35),'components/auth/entry.tsx','app/api/owner/[action]/route.ts','browser-auth.mjs')
map_([35],'components/core/admin-shell.tsx app/admin/(secure)/page.tsx','app/api/admin/dashboard/route.ts','')
map_([36,37,43],'components/editorial/content-shell.tsx components/editorial/profile-editor.tsx components/editorial/revisions.tsx','app/api/admin/content/[...path]/route.ts','verify-editorial-browser.mjs')
map_([38,39,40,41,42,44,45,46],'components/phase2/section-editor.tsx components/editorial/translation.tsx','app/api/admin/sections/[[...path]]/route.ts app/api/admin/phase2-translation/route.ts app/api/admin/cv/[...path]/route.ts','verify-phase2-a-browser.mjs verify-phase2-b-browser.mjs')
map_([47,48,49],'components/phase3/project-list.tsx components/phase3/project-editor.tsx components/phase3/project-fields.tsx','app/api/admin/projects/[[...path]]/route.ts','verify-phase3-c-browser.mjs')
map_([50,51,52,54],'components/phase3/project-tools.tsx','app/api/admin/project-tools/[[...path]]/route.ts app/api/admin/media/[...path]/route.ts','verify-phase3-c-browser.mjs')
map_([53],'components/editorial/media-picker.tsx','app/api/admin/media/[...path]/route.ts','verify-editorial-browser.mjs')
map_(range(55,60),'components/editorial/profile-editor.tsx components/editorial/revisions.tsx components/phase2/section-editor.tsx components/phase3/project-editor.tsx','app/api/admin/content/[...path]/route.ts app/api/admin/projects/[[...path]]/route.ts app/api/admin/sections/[[...path]]/route.ts','verify-editorial-browser.mjs verify-phase3-c-browser.mjs')
map_(range(60,68),'components/phase4/consultation-admin.tsx','app/api/admin/consultations/[[...path]]/route.ts','verify-phase4-a-browser.mjs')
map_(range(68,72),'components/phase4/messages.tsx','app/api/admin/messages/[[...path]]/route.ts','verify-phase4-b-browser.mjs')
map_([72],'components/phase4/communications.tsx','app/api/admin/communications/[[...path]]/route.ts','verify-phase4-b-browser.mjs')
map_([73,74,75,76,79],'components/phase2/website-editor.tsx','app/api/admin/sections/[[...path]]/route.ts','verify-website-browser.mjs')
map_([77,78],'components/phase5/analytics-admin.tsx','app/api/admin/analytics/[[...path]]/route.ts','verify-phase5-a-browser.mjs')
map_([80,81,82,83],'components/operations/operations.tsx','app/api/admin/operations/[...path]/route.ts','verify-phase5-c-browser.mjs')
map_([84,85,86],'components/phase5/exports.tsx','app/api/admin/exports/[[...path]]/route.ts','verify-phase5-b-browser.mjs')
map_([87,88],'components/phase5/backups.tsx','app/api/admin/backups/[[...path]]/route.ts','verify-phase5-c-browser.mjs')
map_([89,90,91],'components/phase4/privacy.tsx','app/api/admin/operations/[...path]/route.ts','verify-phase4-c-browser.mjs')
map_(range(92,103),'components/auth/settings.tsx components/auth/entry.tsx','app/api/admin/[action]/route.ts app/api/owner/[action]/route.ts','')
map_([103,104],'components/auth/reauth.tsx components/core/admin-shell.tsx','app/api/admin/[action]/route.ts','')
# Attach concrete route modules by exact canonical path resolution, preserving the approved overlay text.
route_index={}
for f in (ROOT/'app').rglob('page.tsx'):
 route='/'+str(f.relative_to(ROOT/'app')).removesuffix('/page.tsx')
 route=re.sub(r'/\([^/]+\)','',route).replace('[locale]','{locale}')
 route=re.sub(r'\[([^\]]+)\]',r':\1',route);route_index[route]=str(f.relative_to(ROOT))
route_index['/{locale}/cv']='app/[locale]/cv/route.ts'
def uniq(seq): return list(dict.fromkeys(seq))
def context(pids):
 u,h,t=[],[],[]
 for p in pids:
  a,b,c=mapping[p];u+=a;h+=b;t+=c
 return uniq(u),uniq(h),uniq(t)
assert len(mapping)==104 and set(mapping)=={p['Page ID'] for p in pages}
for u,h,t in mapping.values():
 for p in u+h+['scripts/'+x for x in t]: assert (ROOT/p).is_file(),p
records=[]
for r in pages:
 p=r['Page ID'];route=r['Route/overlay'].strip('`').split(' (')[0].split('#')[0]
 ui,h,t=context([p]);actual=route_index.get(route,'')
 records.append({'id':p,'name':r['Stage 5 name'],'approved_route':r['Route/overlay'],'actual_route_module':actual,'source_context':';'.join(ui),'handler_context':';'.join(h),'test_suite_context':';'.join(t),'boundary':r['Access boundary'],'original_action_ids':r['Action IDs'],'review_status':'context mapped; individual state/action coverage not inferred','approved_row_sha256':digest(r)})
write('destinations',records)
def norm(s):return re.sub(r'[^a-z0-9]+',' ',s.lower()).strip()
@lru_cache(maxsize=None)
def normlines(fn):return [(i,norm(line)) for i,line in enumerate((ROOT/fn).read_text().splitlines(),1)]
def literal_hits(control,paths):
 needle=norm(control)
 if len(needle)<5 or len(needle.split())>12:return []
 found=[]
 for fn in paths:
  for i,line in normlines(fn):
   if needle in line:
    found.append(f'{fn}:{i}');break
 return found
ar=[]
for r in actions:
 pids=ids(r['Page IDs'],'PAGE');assert pids,r['Action ID']
 ui,h,t=context(pids)
 # Exact normalized full label only: match is textual evidence, not assertion of behavior.
 hits=literal_hits(r['Control'],ui)
 testhits=literal_hits(r['Control'],['scripts/'+x for x in t])
 ar.append({'id':r['Action ID'],'pages':r['Page IDs'],'control':r['Control'],'part':r['Part'],'original_rule_source':r['Source'],'original_rule_sha256':hashlib.sha256(r['Original exact source rule'].encode()).hexdigest(),'source_context_ref':r['Page IDs'],'exact_label_source_candidate':';'.join(hits),'test_label_candidate':';'.join(testhits),'status':'literal source candidate; requires behavioral validation' if hits else 'context only; exact control/branches unverified'})
assert len({r['id'] for r in ar})==1369
for i in range(0,len(ar),100):write(f'actions-{i//100+1:02}',ar[i:i+100])
features=[]
for r in table('Feature',40):
 pids=ids(r['Approved destinations'],'PAGE');ui,h,t=context(pids)
 features.append({'id':r['Feature ID'],'family':r['Approved family'],'pages':r['Approved destinations'],'part':r['Part'],'source_context_ref':r['Approved destinations'],'status':'mapped capability context; not an independent acceptance pass','approved_row_sha256':digest(r)})
write('features',features)
for name,n,idkey,partkey in [('Business_Rule',53,'Rule ID','Primary owner'),('Acceptance',430,'Acceptance ID','Owning part'),('API',37,'API capability','Primary part'),('Entity',49,'Entity','Primary part'),('Journey',15,'Journey ID','Primary acceptance phase')]:
 write(name.lower(),[{'id':r[idkey],'part':r[partkey],'approved_row_sha256':digest(r),'status':'original requirement indexed; applicable earlier evidence and final checks required'} for r in table(name,n)])
summary={'approved_zip_sha256':EXPECTED,'baseline_commit':'d4004e985969e7a10fffe7a45d9636db6b8cc776','baseline_tree':'d28b1074913a15f8d00a6f27b7d7d957738ed27c','counts':{'destinations':104,'actions':1369,'features':40,'business_rules':53,'acceptance':430,'api':37,'entity':49,'journeys':15},'literal_source_label_candidates':sum(bool(r['exact_label_source_candidate']) for r in ar),'test_label_candidates':sum(bool(r['test_label_candidate']) for r in ar),'independent_action_branch_passes_claimed':0,'prior_exact_main_workflow_runs':[52528626610,52528626716]}
(OUT/'summary.json').write_text(json.dumps(summary,indent=2)+'\n')
print(json.dumps(summary,indent=2))
