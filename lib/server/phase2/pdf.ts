import 'server-only';
import {PDFDocument,PDFArray,PDFDict,PDFName,PDFStream,PDFRef,PDFInvalidObject} from 'pdf-lib';
import {AppError} from '../http';
export const maxPdfBytes=15*1024*1024;
const invalid=()=>new AppError('UNSUPPORTED_MEDIA','cv.invalidPdf');
const forbidden=new Set(['AA','OpenAction','JavaScript','JS','Launch','EmbeddedFiles','EmbeddedFile','Filespec','FileSpec','EF','RF','AcroForm','XFA','RichMedia','RichMediaContent','RichMediaSettings','3D','Movie','Sound','Rendition','SubmitForm','ImportData','GoToR','GoToE','URI','Action','GoTo','Named','SetOCGState','Hide','ResetForm','Trans','Thread','FileAttachment','Encrypt','ObjStm','XRef']);
// A strict classic-xref preflight prevents PDF-lib's repair parser from accepting malformed offsets.
function classicXref(raw:string,offset:number){
 if(raw.length-offset>1024*1024)throw invalid();
 const lines=raw.slice(offset).split(/\r\n|\n|\r/);if(lines.shift()?.trim()!=='xref')throw invalid();
 const live=new Set<string>();let total=0,foundTrailer=false;const ids=new Set<number>();
 for(let i=0;i<lines.length;){const line=lines[i++].trim();if(!line)continue;if(line.startsWith('trailer')){foundTrailer=true;break;}
  const section=line.match(/^(\d+)\s+(\d+)$/);if(!section)throw invalid();const first=Number(section[1]),count=Number(section[2]);
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(count)||first<0||count<1||first+count>100000||total+count>20000)throw invalid();total+=count;
  for(let n=0;n<count;n++){const entry=lines[i++]?.match(/^\s*(\d{10})\s+(\d{5})\s+([nf])\s*$/);if(!entry||ids.has(first+n))throw invalid();ids.add(first+n);if(entry[3]!=='n')continue;
   const position=Number(entry[1]),generation=Number(entry[2]);if(position<=0||position>=offset||!new RegExp('^'+(first+n)+'\\s+'+generation+'\\s+obj\\b').test(raw.slice(position,position+80)))throw invalid();live.add((first+n)+' '+generation);
  }
 }
 if(!foundTrailer||!live.size)throw invalid();return live;
}
// Explicitly support ordinary non-incremental PDFs with a classic xref table.
// Compressed object/xref containers are rejected prior to parsing to prevent encoded active
// structures and unbounded decompression. Users can export a standard non-interactive PDF.
export async function validatePdf(bytes:Buffer,mime:string,filename:string){
 if(mime!=='application/pdf'||!filename.toLowerCase().endsWith('.pdf')||filename.length>180||/[\\/\0\r\n]/.test(filename)||bytes.length<128||bytes.length>maxPdfBytes)throw invalid();
 const raw=bytes.toString('latin1');
 if(!/^%PDF-1\.[0-7](?:\r\n|\r|\n)/.test(raw)&&!/^%PDF-2\.0(?:\r\n|\r|\n)/.test(raw))throw invalid();
 const tail=raw.match(/startxref[\t\r\n ]+(\d+)[\t\r\n ]+%%EOF[\t\r\n ]*$/);
 if(!tail||!Number.isSafeInteger(Number(tail[1]))||!/^xref\s/.test(raw.slice(Number(tail[1]),Number(tail[1])+8))||(raw.match(/startxref\b/g)?.length??0)!==1)throw invalid();
 // Reject potentially active object containers and incremental-history references before PDF-lib
 // can interpret/decompress them; PDF names may be escaped using #hh.
 let rawNames=0;
 for(const match of raw.matchAll(/\/[A-Za-z0-9#_.-]+/g)){if(++rawNames>400000)throw invalid();const n=match[0].slice(1).replace(/#([0-9a-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16)));if(['ObjStm','XRef','Prev','XRefStm','Encrypt'].includes(n))throw invalid();}
 try {
  const xref=classicXref(raw,Number(tail[1]));
  const doc=await PDFDocument.load(bytes,{ignoreEncryption:false,throwOnInvalidObject:true,updateMetadata:false});
  if(doc.isEncrypted||doc.getPageCount()<1||doc.getPageCount()>100)throw invalid();
  const seen=new Set<object>();let visited=0;
  const check=(o:unknown,depth=0)=>{
   if(!o||typeof o!=='object'||seen.has(o))return;
   if(++visited>100000||depth>120)throw invalid();
   seen.add(o);
   if(o instanceof PDFInvalidObject)throw invalid();
   if(o instanceof PDFRef){const referenced=doc.context.lookup(o);if(!referenced)throw invalid();check(referenced,depth+1);return;}
   if(o instanceof PDFName){const key=o.decodeText();if(forbidden.has(key))throw invalid();return;}
   if(o instanceof PDFStream){if(o.dict.has(PDFName.of('F'))||o.dict.has(PDFName.of('FFilter'))||o.dict.has(PDFName.of('FDecodeParms')))throw invalid();check(o.dict,depth+1);return;}
   if(o instanceof PDFArray){for(let i=0;i<o.size();i++)check(o.get(i),depth+1);return;}
   if(o instanceof PDFDict){for(const [k,v] of o.entries()){
    const name=k.decodeText();
    const resolved=v instanceof PDFRef?doc.context.lookup(v):v;
    if(forbidden.has(name)||name==='A'&&resolved instanceof PDFDict&&resolved.has(PDFName.of('S'))||name==='F'&&resolved instanceof PDFDict)throw invalid();
    check(k,depth+1);check(v,depth+1);
   }}
  };
  // Scan all indirect objects, including unreferenced and resource objects; no active data
  // in the catalog, annotations, embedded file entries, external filters, or orphan objects.
  for(const [ref,object] of doc.context.enumerateIndirectObjects()){if(!xref.has(ref.objectNumber+' '+ref.generationNumber))throw invalid();check(object);}
  if(doc.context.enumerateIndirectObjects().length!==xref.size)throw invalid();
  return {pages:doc.getPageCount()};
 }catch(e){if(e instanceof AppError)throw e;throw invalid();}
}
export async function readBoundedPdf(request:Request):Promise<Buffer>{
 const declared=request.headers.get('content-length');if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)>maxPdfBytes))throw new AppError('PAYLOAD_TOO_LARGE','cv.tooLarge');
 if(!request.body)throw invalid();const reader=request.body.getReader();const parts:Uint8Array[]=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxPdfBytes){await reader.cancel();throw new AppError('PAYLOAD_TOO_LARGE','cv.tooLarge')}parts.push(value);}return Buffer.concat(parts,size)}finally{reader.releaseLock()}
}
